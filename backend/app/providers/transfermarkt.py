from dataclasses import dataclass, field
from datetime import date, datetime, timezone
import re
from typing import Any
from urllib.parse import quote

import httpx

from app.providers.base import ProviderError, normalize_name

TM_SEARCH_API = "https://transfermarkt-api.fly.dev/players/search"
TM_CEAPI_BASE = "https://www.transfermarkt.com/ceapi"

_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "en-US,en;q=0.9",
}


def parse_eur_amount(raw: str | None) -> tuple[float | None, str, str]:
    """
    Parse Transfermarkt fee / market-value strings into (amount_eur, fee_type, reliability).
    Strictly distinguishes reported fees, free transfers, loans, youth promotions, and undisclosed fees.
    """
    text = (raw or "").strip()
    lower = text.lower()
    if not text or text in {"-", "—", "n/a"}:
        return None, "youth_or_internal", "not_applicable"
    if "?" in text or "undisclosed" in lower:
        return None, "undisclosed", "undisclosed"
    if "free" in lower:
        return 0.0, "free_transfer", "confirmed"
    if "end of loan" in lower:
        return 0.0, "loan_return", "confirmed"

    is_loan = "loan" in lower
    m = re.search(r"([0-9]+(?:[.,][0-9]+)?)\s*([mkb])?", lower.replace("€", ""))
    if not m:
        return (0.0, "loan", "confirmed") if is_loan else (None, "unknown", "undisclosed")

    num = float(m.group(1).replace(",", "."))
    unit = (m.group(2) or "").lower()
    if unit == "b":
        amount = num * 1_000_000_000.0
    elif unit == "m":
        amount = num * 1_000_000.0
    elif unit == "k":
        amount = num * 1_000.0
    else:
        amount = num

    if is_loan:
        return round(amount, 2), "loan_fee", "reported"
    return round(amount, 2), "permanent_transfer", "reported"


def _parse_tm_date(raw: str | None) -> date | None:
    if not raw:
        return None
    for fmt in ("%Y-%m-%d", "%d/%m/%Y", "%b %d, %Y"):
        try:
            return datetime.strptime(raw.strip(), fmt).date()
        except ValueError:
            continue
    return None


@dataclass
class TransfermarktTransfer:
    from_club: str | None
    to_club: str | None
    transfer_date: date | None
    age_at_transfer: float | None
    fee_eur: float | None
    fee_type: str
    fee_reliability: str
    raw_fee: str | None = None


@dataclass
class TransfermarktValuation:
    observation_date: date
    value_eur: float
    club_at_date: str | None


@dataclass
class TransfermarktBundle:
    external_id: str
    matched_name: str
    nationality: str | None
    current_club: str | None
    current_market_value_eur: float | None
    transfers: list[TransfermarktTransfer] = field(default_factory=list)
    valuations: list[TransfermarktValuation] = field(default_factory=list)
    retrieved_at: datetime = field(default_factory=lambda: datetime.now(timezone.utc))


class TransfermarktProvider:
    """
    Live Transfermarkt data adapter resolving players by name + club hint,
    then fetching official Transfermarkt CEAPI transfer history & market-value curves.
    """

    source_name = "transfermarkt"

    def __init__(self, timeout_sec: float = 20.0):
        self.timeout_sec = timeout_sec

    async def resolve_player(
        self, full_name: str, *, club_hint: str | None = None
    ) -> dict[str, Any]:
        url = f"{TM_SEARCH_API}/{quote(full_name)}"
        async with httpx.AsyncClient(follow_redirects=True, timeout=self.timeout_sec) as client:
            resp = await client.get(url, headers=_HEADERS)
            if resp.status_code == 200:
                results = resp.json().get("results", [])
            else:
                # Fallback directly to Transfermarkt public search HTML when community proxy rate-limits (429)
                html_resp = await client.get(
                    f"https://www.transfermarkt.com/schnellsuche/ergebnis/schnellsuche?query={quote(full_name)}",
                    headers=_HEADERS,
                )
                if html_resp.status_code != 200:
                    raise ProviderError(
                        f"Transfermarkt search returned HTTP {resp.status_code} (fallback HTTP {html_resp.status_code}) for '{full_name}'",
                        status_code=resp.status_code,
                        source=self.source_name,
                    )
                matches = re.findall(
                    r'href="/([^"/]+)/profil/spieler/(\d+)"[^>]*title="([^"]+)"',
                    html_resp.text,
                )
                seen_ids: set[str] = set()
                results = []
                for _slug, sid, title in matches:
                    if sid in seen_ids:
                        continue
                    seen_ids.add(sid)
                    results.append({"id": sid, "name": title, "club": {}, "marketValue": 0})
        if not results:
            raise ProviderError(
                f"No Transfermarkt profile found matching '{full_name}'.",
                status_code=404,
                source=self.source_name,
            )

        norm_target = normalize_name(full_name)
        norm_club = normalize_name(club_hint or "")

        def score(item: dict[str, Any]) -> tuple[int, int, float]:
            item_name = normalize_name(item.get("name", ""))
            exact_name = 2 if item_name == norm_target else (1 if norm_target in item_name else 0)
            club_name = normalize_name((item.get("club") or {}).get("name", ""))
            club_match = 1 if (norm_club and (norm_club in club_name or club_name in norm_club)) else 0
            mv = float(item.get("marketValue") or 0)
            return (exact_name, club_match, mv)

        best = max(results, key=score)
        return best

    async def fetch_player_financials(
        self, full_name: str, *, external_id: str | None = None, club_hint: str | None = None
    ) -> TransfermarktBundle:
        matched_name = full_name
        nationality: str | None = None
        current_club: str | None = None
        current_mv: float | None = None

        if external_id is None:
            resolved = await self.resolve_player(full_name, club_hint=club_hint)
            external_id = str(resolved["id"])
            matched_name = resolved.get("name") or full_name
            nats = resolved.get("nationalities") or []
            nationality = nats[0] if nats else None
            current_club = (resolved.get("club") or {}).get("name")
            if resolved.get("marketValue") is not None:
                current_mv = float(resolved["marketValue"])

        async with httpx.AsyncClient(follow_redirects=True, timeout=self.timeout_sec) as client:
            mv_resp = await client.get(
                f"{TM_CEAPI_BASE}/marketValueDevelopment/graph/{external_id}", headers=_HEADERS
            )
            tr_resp = await client.get(
                f"{TM_CEAPI_BASE}/transferHistory/list/{external_id}", headers=_HEADERS
            )

        if mv_resp.status_code != 200 and tr_resp.status_code != 200:
            raise ProviderError(
                f"Transfermarkt CEAPI unavailable (MV HTTP {mv_resp.status_code}, Transfers HTTP {tr_resp.status_code})",
                status_code=mv_resp.status_code,
                source=self.source_name,
            )

        valuations: list[TransfermarktValuation] = []
        if mv_resp.status_code == 200:
            mv_json = mv_resp.json()
            for row in mv_json.get("list", []):
                obs_date = _parse_tm_date(row.get("datum_mw"))
                val = row.get("y")
                if obs_date is not None and val is not None:
                    valuations.append(
                        TransfermarktValuation(
                            observation_date=obs_date,
                            value_eur=float(val),
                            club_at_date=row.get("verein") or None,
                        )
                    )
            if valuations and current_mv is None:
                current_mv = valuations[-1].value_eur

        transfers: list[TransfermarktTransfer] = []
        if tr_resp.status_code == 200:
            tr_json = tr_resp.json()
            for row in tr_json.get("transfers", []):
                t_date = _parse_tm_date(row.get("dateUnformatted") or row.get("date"))
                fee_eur, fee_type, reliability = parse_eur_amount(row.get("fee"))
                from_club = (row.get("from") or {}).get("clubName")
                to_club = (row.get("to") or {}).get("clubName")
                transfers.append(
                    TransfermarktTransfer(
                        from_club=from_club,
                        to_club=to_club,
                        transfer_date=t_date,
                        age_at_transfer=None,
                        fee_eur=fee_eur,
                        fee_type=fee_type,
                        fee_reliability=reliability,
                        raw_fee=row.get("fee"),
                    )
                )

        return TransfermarktBundle(
            external_id=external_id,
            matched_name=matched_name,
            nationality=nationality,
            current_club=current_club,
            current_market_value_eur=current_mv,
            transfers=transfers,
            valuations=valuations,
            retrieved_at=datetime.now(timezone.utc),
        )
