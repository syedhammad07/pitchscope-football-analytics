import asyncio
import codecs
from datetime import datetime, timezone
import json
import re
import time
from typing import Any

from bs4 import BeautifulSoup
import httpx

from app.core.config import settings
from app.providers.base import (
    BaseDataProvider,
    ProviderError,
    ProviderLeaguePlayer,
    ProviderMatchStat,
    ProviderPlayerBundle,
    ProviderPlayerSeasonHistory,
    ProviderShot,
    normalize_shot_outcome,
    understat_to_metric_coords,
)

UNDERSTAT_BASE_URL = "https://understat.com"

SUPPORTED_UNDERSTAT_LEAGUES: dict[str, dict[str, Any]] = {
    "EPL": {"name": "Premier League", "country": "England", "tier": 1},
    "La_Liga": {"name": "La Liga", "country": "Spain", "tier": 1},
    "Bundesliga": {"name": "Bundesliga", "country": "Germany", "tier": 1},
    "Serie_A": {"name": "Serie A", "country": "Italy", "tier": 1},
    "Ligue_1": {"name": "Ligue 1", "country": "France", "tier": 1},
    "RFPL": {"name": "Russian Premier League", "country": "Russia", "tier": 1},
}

_DEFAULT_HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "en-US,en;q=0.9",
}


def _safe_int(val: Any) -> int | None:
    if val is None or val == "":
        return None
    try:
        return int(float(val))
    except (TypeError, ValueError):
        return None


def _safe_float(val: Any) -> float | None:
    if val is None or val == "":
        return None
    try:
        return float(val)
    except (TypeError, ValueError):
        return None


def _parse_understat_date(raw: str | None) -> datetime | None:
    if not raw:
        return None
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d"):
        try:
            return datetime.strptime(raw.strip(), fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


def extract_embedded_json(html: str, var_name: str) -> Any | None:
    """Extract `var <var_name> = JSON.parse('...')` from Understat HTML."""
    pattern = rf"var\s+{re.escape(var_name)}\s*=\s*JSON\.parse\('((?:\\.|[^'\\])*)'\)"
    match = re.search(pattern, html)
    if not match:
        return None
    raw_escaped = match.group(1)
    decoded = codecs.decode(raw_escaped, "unicode_escape")
    # Fix surrogate/utf-8 byte sequences when unicode_escape decodes raw utf-8 hex escapes
    try:
        decoded = decoded.encode("latin-1").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        pass
    return json.loads(decoded)


def extract_player_name_from_html(html: str) -> str | None:
    soup = BeautifulSoup(html, "html.parser")
    # Understat header breadcrumb / H1 typically carries the player's display name
    for selector in (
        "ul.breadcrumb li:last-child",
        "div.header-wrapper h1",
        "h1",
    ):
        el = soup.select_one(selector)
        if el and el.get_text(strip=True):
            text = el.get_text(strip=True)
            if text.lower() not in {"understat", "home", "players"}:
                return text
    if soup.title and soup.title.string:
        title = soup.title.string.strip()
        # Often "Erling Haaland | Understat.com" or "Erling Haaland Stats ..."
        for sep in ("|", " - ", " Stats"):
            if sep in title:
                candidate = title.split(sep)[0].strip()
                if candidate:
                    return candidate
    return None


def _is_understat_maintenance(html: str) -> bool:
    lower = (html or "").lower()
    return "we will come back soon" in lower or "/css/errors.css" in lower


class UnderstatProvider(BaseDataProvider):
    """
    Respectful Understat data provider supporting both Understat's XHR JSON endpoints
    (/getLeagueData, /getPlayerData) and embedded HTML script fallback.
    """

    source_name = "understat"
    _rate_lock = asyncio.Lock()
    _last_request_ts: float = 0.0

    def __init__(self, client: httpx.AsyncClient | None = None):
        self._external_client = client

    async def _respect_rate_limit(self) -> None:
        async with self._rate_lock:
            elapsed = time.monotonic() - UnderstatProvider._last_request_ts
            wait = settings.understat_min_request_interval_sec - elapsed
            if wait > 0:
                await asyncio.sleep(wait)
            UnderstatProvider._last_request_ts = time.monotonic()

    async def _get(
        self,
        path: str,
        *,
        xhr: bool = False,
        referer: str | None = None,
    ) -> httpx.Response:
        url = f"{UNDERSTAT_BASE_URL}{path}"
        headers = dict(_DEFAULT_HEADERS)
        if xhr:
            headers["X-Requested-With"] = "XMLHttpRequest"
            headers["Accept"] = "application/json, text/javascript, */*; q=0.01"
        else:
            headers["Accept"] = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8"
        if referer:
            headers["Referer"] = referer

        last_exc: Exception | None = None
        for attempt in range(1, settings.understat_max_retries + 1):
            await self._respect_rate_limit()
            try:
                if self._external_client is not None:
                    resp = await self._external_client.get(
                        url, headers=headers, timeout=settings.understat_timeout_sec
                    )
                else:
                    async with httpx.AsyncClient(
                        follow_redirects=True, timeout=settings.understat_timeout_sec
                    ) as client:
                        resp = await client.get(url, headers=headers)

                if resp.status_code == 200:
                    return resp
                if resp.status_code in {429, 500, 502, 503, 504} and attempt < settings.understat_max_retries:
                    await asyncio.sleep(1.5 * attempt)
                    continue
                return resp
            except httpx.HTTPError as exc:
                last_exc = exc
                if attempt < settings.understat_max_retries:
                    await asyncio.sleep(1.5 * attempt)
                    continue
                raise ProviderError(
                    f"Understat network error for {path}: {exc}", source=self.source_name
                ) from exc

        raise ProviderError(
            f"Understat request failed for {path}: {last_exc}", source=self.source_name
        )

    async def fetch_league_players(
        self, league_code: str, season_year: int
    ) -> tuple[list[ProviderLeaguePlayer], int]:
        if league_code not in SUPPORTED_UNDERSTAT_LEAGUES:
            raise ProviderError(
                f"Unsupported Understat league '{league_code}'. "
                f"Supported: {', '.join(SUPPORTED_UNDERSTAT_LEAGUES)}",
                source=self.source_name,
            )

        retrieved_at = datetime.now(timezone.utc)
        raw_players: list[dict[str, Any]] | None = None
        http_status = 200

        # Strategy 1: Understat XHR JSON endpoint
        xhr_resp = await self._get(
            f"/getLeagueData/{league_code}/{season_year}",
            xhr=True,
            referer=f"{UNDERSTAT_BASE_URL}/league/{league_code}/{season_year}",
        )
        http_status = xhr_resp.status_code
        if xhr_resp.status_code == 200:
            try:
                payload = xhr_resp.json()
                if isinstance(payload, dict) and isinstance(payload.get("players"), list):
                    raw_players = payload["players"]
            except ValueError:
                raw_players = None

        # Strategy 2: Embedded JSON inside league HTML page
        if raw_players is None:
            html_resp = await self._get(f"/league/{league_code}/{season_year}", xhr=False)
            http_status = html_resp.status_code
            if html_resp.status_code != 200:
                raise ProviderError(
                    f"Understat returned HTTP {html_resp.status_code} for {league_code}/{season_year}",
                    status_code=html_resp.status_code,
                    source=self.source_name,
                )
            if _is_understat_maintenance(html_resp.text):
                raise ProviderError(
                    "Understat is currently displaying its site-wide maintenance page "
                    "('We will come back soon'). Cached data remains available; use StatsBomb Open Data "
                    "or retry once Understat resumes service.",
                    status_code=503,
                    source=self.source_name,
                )
            parsed = extract_embedded_json(html_resp.text, "playersData")
            if not isinstance(parsed, list):
                raise ProviderError(
                    f"Could not parse playersData from Understat {league_code}/{season_year}. "
                    "The site may be undergoing maintenance or changed its page structure.",
                    status_code=html_resp.status_code,
                    source=self.source_name,
                )
            raw_players = parsed

        players: list[ProviderLeaguePlayer] = []
        for row in raw_players:
            ext_id = str(row.get("id", "")).strip()
            name = str(row.get("player_name", "")).strip()
            if not ext_id or not name:
                continue
            players.append(
                ProviderLeaguePlayer(
                    external_player_id=ext_id,
                    player_name=name,
                    team_name=str(row.get("team_title", "")).strip(),
                    league_code=league_code,
                    season_year=season_year,
                    raw_position=row.get("position") or None,
                    matches=_safe_int(row.get("games")),
                    minutes=_safe_int(row.get("time")),
                    goals=_safe_int(row.get("goals")),
                    assists=_safe_int(row.get("assists")),
                    shots=_safe_int(row.get("shots")),
                    key_passes=_safe_int(row.get("key_passes")),
                    xg=_safe_float(row.get("xG")),
                    npxg=_safe_float(row.get("npxG")),
                    npg=_safe_int(row.get("npg")),
                    xa=_safe_float(row.get("xA")),
                    xg_chain=_safe_float(row.get("xGChain")),
                    xg_buildup=_safe_float(row.get("xGBuildup")),
                    yellow_cards=_safe_int(row.get("yellow_cards")),
                    red_cards=_safe_int(row.get("red_cards")),
                    source=self.source_name,
                    retrieved_at=retrieved_at,
                )
            )
        return players, http_status

    async def fetch_player_bundle(self, external_player_id: str) -> ProviderPlayerBundle:
        ext_id = str(external_player_id).strip()
        retrieved_at = datetime.now(timezone.utc)
        groups_data: dict[str, Any] | None = None
        matches_data: list[dict[str, Any]] | None = None
        shots_data: list[dict[str, Any]] | None = None
        player_name: str | None = None
        http_status = 200

        # Strategy 1: Understat XHR JSON endpoint
        xhr_resp = await self._get(
            f"/getPlayerData/{ext_id}",
            xhr=True,
            referer=f"{UNDERSTAT_BASE_URL}/player/{ext_id}",
        )
        http_status = xhr_resp.status_code
        if xhr_resp.status_code == 200:
            try:
                payload = xhr_resp.json()
                if isinstance(payload, dict):
                    groups_data = payload.get("groups")
                    matches_data = payload.get("matches")
                    shots_data = payload.get("shots")
                    if isinstance(payload.get("player"), dict):
                        player_name = payload["player"].get("name")
            except ValueError:
                groups_data = None

        # Strategy 2: Embedded JSON inside player HTML page
        if shots_data is None or matches_data is None:
            html_resp = await self._get(f"/player/{ext_id}", xhr=False)
            http_status = html_resp.status_code
            if html_resp.status_code != 200:
                raise ProviderError(
                    f"Understat returned HTTP {html_resp.status_code} for player {ext_id}",
                    status_code=html_resp.status_code,
                    source=self.source_name,
                )
            if _is_understat_maintenance(html_resp.text):
                raise ProviderError(
                    "Understat is currently displaying its site-wide maintenance page "
                    "('We will come back soon'). Cached data remains available; use StatsBomb Open Data "
                    "or retry once Understat resumes service.",
                    status_code=503,
                    source=self.source_name,
                )
            html = html_resp.text
            player_name = player_name or extract_player_name_from_html(html)
            groups_data = groups_data or extract_embedded_json(html, "groupsData")
            matches_data = matches_data or extract_embedded_json(html, "matchesData")
            shots_data = shots_data or extract_embedded_json(html, "shotsData")

        if shots_data is None and matches_data is None:
            raise ProviderError(
                f"Could not extract player data for Understat player {ext_id}.",
                status_code=http_status,
                source=self.source_name,
            )

        seasons = self._parse_season_groups(groups_data or {}, retrieved_at)
        shots = self._parse_shots(shots_data or [], retrieved_at)
        if not player_name and shots_data:
            player_name = shots_data[0].get("player")
        matches = self._parse_matches(matches_data or [], shots, seasons, retrieved_at)

        return ProviderPlayerBundle(
            external_player_id=ext_id,
            player_name=player_name,
            seasons=seasons,
            matches=matches,
            shots=shots,
            source=self.source_name,
            http_status=http_status,
            raw_metadata={
                "seasons_count": len(seasons),
                "matches_count": len(matches),
                "shots_count": len(shots),
            },
        )

    def _parse_season_groups(
        self, groups_data: dict[str, Any], retrieved_at: datetime
    ) -> list[ProviderPlayerSeasonHistory]:
        season_rows = groups_data.get("season", []) if isinstance(groups_data, dict) else []
        parsed: list[ProviderPlayerSeasonHistory] = []
        for row in season_rows:
            year = _safe_int(row.get("season"))
            if year is None:
                continue
            parsed.append(
                ProviderPlayerSeasonHistory(
                    season_year=year,
                    team_name=str(row.get("team", "")).strip(),
                    raw_position=row.get("position") or None,
                    matches=_safe_int(row.get("games")),
                    minutes=_safe_int(row.get("time")),
                    goals=_safe_int(row.get("goals")),
                    assists=_safe_int(row.get("assists")),
                    shots=_safe_int(row.get("shots")),
                    key_passes=_safe_int(row.get("key_passes")),
                    xg=_safe_float(row.get("xG")),
                    npxg=_safe_float(row.get("npxG")),
                    npg=_safe_int(row.get("npg")),
                    xa=_safe_float(row.get("xA")),
                    xg_chain=_safe_float(row.get("xGChain")),
                    xg_buildup=_safe_float(row.get("xGBuildup")),
                    yellow_cards=_safe_int(row.get("yellow")),
                    red_cards=_safe_int(row.get("red")),
                    source=self.source_name,
                    retrieved_at=retrieved_at,
                )
            )
        return parsed

    def _parse_shots(
        self, shots_data: list[dict[str, Any]], retrieved_at: datetime
    ) -> list[ProviderShot]:
        parsed: list[ProviderShot] = []
        for row in shots_data:
            shot_id = str(row.get("id", "")).strip()
            match_id = str(row.get("match_id", "")).strip()
            raw_x = _safe_float(row.get("X"))
            raw_y = _safe_float(row.get("Y"))
            xg = _safe_float(row.get("xG"))
            season_year = _safe_int(row.get("season"))
            if not shot_id or raw_x is None or raw_y is None or xg is None or season_year is None:
                continue

            h_a = str(row.get("h_a", "")).lower()
            home_team = str(row.get("h_team", "")).strip()
            away_team = str(row.get("a_team", "")).strip()
            venue = "Home" if h_a == "h" else "Away"
            opponent = away_team if venue == "Home" else home_team

            minute = _safe_int(row.get("minute"))
            half = "1st Half" if (minute is not None and minute <= 45) else "2nd Half"
            norm_x, norm_y = understat_to_metric_coords(raw_x, raw_y)
            raw_outcome = str(row.get("result", "")).strip()

            parsed.append(
                ProviderShot(
                    external_shot_id=shot_id,
                    external_match_id=match_id,
                    season_year=season_year,
                    match_date=_parse_understat_date(row.get("date")),
                    home_team=home_team,
                    away_team=away_team,
                    venue=venue,
                    opponent=opponent,
                    minute=minute,
                    half=half,
                    raw_x=raw_x,
                    raw_y=raw_y,
                    norm_x=norm_x,
                    norm_y=norm_y,
                    xg=xg,
                    raw_outcome=raw_outcome,
                    outcome=normalize_shot_outcome(raw_outcome),
                    shot_type=row.get("shotType") or None,
                    situation=row.get("situation") or None,
                    assisted_by=row.get("player_assisted") or None,
                    last_action=row.get("lastAction") or None,
                    home_goals_at_match=_safe_int(row.get("h_goals")),
                    away_goals_at_match=_safe_int(row.get("a_goals")),
                    source=self.source_name,
                    retrieved_at=retrieved_at,
                )
            )
        return parsed

    def _parse_matches(
        self,
        matches_data: list[dict[str, Any]],
        shots: list[ProviderShot],
        seasons: list[ProviderPlayerSeasonHistory],
        retrieved_at: datetime,
    ) -> list[ProviderMatchStat]:
        shot_venue_by_match = {s.external_match_id: s.venue for s in shots if s.external_match_id}
        teams_by_season: dict[int, set[str]] = {}
        for s in seasons:
            if s.team_name:
                teams_by_season.setdefault(s.season_year, set()).add(s.team_name.lower())

        parsed: list[ProviderMatchStat] = []

        for row in matches_data:
            match_id = str(row.get("id", "")).strip()
            season_year = _safe_int(row.get("season"))
            if not match_id or season_year is None:
                continue

            home_team = str(row.get("h_team", "")).strip()
            away_team = str(row.get("a_team", "")).strip()
            venue = shot_venue_by_match.get(match_id)

            if venue is None:
                season_teams = teams_by_season.get(season_year, set())
                home_match = home_team.lower() in season_teams
                away_match = away_team.lower() in season_teams
                if home_match and not away_match:
                    venue = "Home"
                elif away_match and not home_match:
                    venue = "Away"

            team_name: str | None = None
            opponent_name: str | None = None
            if venue == "Home":
                team_name, opponent_name = home_team, away_team
            elif venue == "Away":
                team_name, opponent_name = away_team, home_team

            parsed.append(
                ProviderMatchStat(
                    external_match_id=match_id,
                    season_year=season_year,
                    match_date=_parse_understat_date(row.get("date")),
                    home_team=home_team,
                    away_team=away_team,
                    home_goals=_safe_int(row.get("h_goals")),
                    away_goals=_safe_int(row.get("a_goals")),
                    team_name=team_name,
                    opponent_name=opponent_name,
                    venue=venue,
                    position_played=row.get("position") or None,
                    minutes=_safe_int(row.get("time")),
                    goals=_safe_int(row.get("goals")),
                    assists=_safe_int(row.get("assists")),
                    shots=_safe_int(row.get("shots")),
                    key_passes=_safe_int(row.get("key_passes")),
                    xg=_safe_float(row.get("xG")),
                    npxg=_safe_float(row.get("npxG")),
                    npg=_safe_int(row.get("npg")),
                    xa=_safe_float(row.get("xA")),
                    xg_chain=_safe_float(row.get("xGChain")),
                    xg_buildup=_safe_float(row.get("xGBuildup")),
                    roster_id=str(row.get("roster_id")) if row.get("roster_id") is not None else None,
                    source=self.source_name,
                    retrieved_at=retrieved_at,
                )
            )
        return parsed
