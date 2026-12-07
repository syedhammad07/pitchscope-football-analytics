from typing import Any

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.analytics.expectations import (
    POSITION_EVALUATION_SPECS,
    evaluate_player_expectations,
)
from app.analytics.form_peak import compute_form_and_peak
from app.models.entities import Competition, MarketValue, Player, PlayerSeasonSummary, Season, Transfer
from app.providers.base import CANONICAL_POSITIONS
from app.validation.validator import compute_per90


def compare_players(
    db: Session,
    *,
    player_ids: list[int],
    season_year: int | None = None,
    position_override: str | None = None,
) -> dict[str, Any]:
    """
    Phase 8 Multi-Player Comparison Engine.
    - Uses per-90 metrics and positional peer percentiles (never raw totals alone).
    - Clearly warns on cross-league/cross-competition, cross-position, or playing-time disparities.
    """
    unique_ids = list(dict.fromkeys(player_ids))[:4]
    if len(unique_ids) < 2:
        raise ValueError("Provide at least 2 distinct player IDs to compare.")

    profiles: list[dict[str, Any]] = []
    competitions_seen: set[str] = set()
    positions_seen: set[str] = set()
    sources_seen: set[str] = set()

    # Determine shared radar position from override or first player
    first_player = db.get(Player, unique_ids[0])
    if first_player is None:
        raise ValueError(f"Player {unique_ids[0]} not found.")
    shared_pos = (
        position_override.upper()
        if position_override and position_override.upper() in CANONICAL_POSITIONS
        else (first_player.primary_position or "ST")
    )
    radar_specs = POSITION_EVALUATION_SPECS.get(shared_pos, POSITION_EVALUATION_SPECS["ST"])

    for pid in unique_ids:
        player = db.get(Player, pid)
        if player is None:
            raise ValueError(f"Player {pid} not found.")

        stmt = (
            select(PlayerSeasonSummary, Season, Competition)
            .join(Season, PlayerSeasonSummary.season_id == Season.id)
            .join(Competition, Season.competition_id == Competition.id)
            .where(PlayerSeasonSummary.player_id == pid)
            .order_by(desc(PlayerSeasonSummary.minutes), desc(Season.start_year))
        )
        if season_year is not None:
            year_rows = db.execute(stmt.where(Season.start_year == season_year)).all()
            rows = year_rows if year_rows else db.execute(stmt).all()
        else:
            rows = db.execute(stmt).all()

        if not rows:
            raise ValueError(f"No season statistics available for player {player.full_name}.")

        pss, season, comp = rows[0]
        competitions_seen.add(f"{comp.name} {season.label}")
        positions_seen.add(pss.canonical_position or player.primary_position or "Unknown")
        sources_seen.add(pss.source)

        # Evaluate every compared player on the SAME shared positional axes so radar is apples-to-apples
        exp = evaluate_player_expectations(
            db,
            player_id=pid,
            season_year=season.start_year,
            position_override=shared_pos,
            source=pss.source,
            competition_code=comp.code,
        )
        form_data = compute_form_and_peak(
            db,
            player_id=pid,
            season_year=season.start_year,
            window=5,
            position_override=shared_pos,
        )

        # Latest market value & latest paid transfer fee (if synced)
        latest_mv = db.execute(
            select(MarketValue)
            .where(MarketValue.player_id == pid)
            .order_by(desc(MarketValue.observation_date))
            .limit(1)
        ).scalar_one_or_none()
        latest_tr = db.execute(
            select(Transfer)
            .where(Transfer.player_id == pid, Transfer.fee_eur.is_not(None), Transfer.fee_eur > 0)
            .order_by(desc(Transfer.transfer_date))
            .limit(1)
        ).scalar_one_or_none()

        pct_by_key = {m["key"]: m["percentile"] for m in exp["metric_percentiles"]}
        val_by_key = {m["key"]: m["value"] for m in exp["metric_percentiles"]}
        pm = pss.extra_metrics or {}

        profiles.append(
            {
                "player_id": player.id,
                "player_name": player.full_name,
                "team_name": pss.team_name,
                "primary_position": pss.canonical_position or player.primary_position,
                "competition_name": comp.name,
                "season_label": season.label,
                "season_year": season.start_year,
                "source": pss.source,
                "matches": pss.matches,
                "minutes": pss.minutes,
                "goals": pss.goals,
                "assists": pss.assists,
                "xg": round(pss.xg, 2) if pss.xg is not None else None,
                "xa": round(pss.xa, 2) if pss.xa is not None else None,
                "goals_per_90": compute_per90(pss.goals, pss.minutes),
                "assists_per_90": compute_per90(pss.assists, pss.minutes),
                "xg_per_90": compute_per90(pss.xg, pss.minutes),
                "xa_per_90": compute_per90(pss.xa, pss.minutes),
                "progressive_passes_per_90": compute_per90(pm.get("progressive_passes"), pss.minutes),
                "progressive_carries_per_90": compute_per90(pm.get("progressive_carries"), pss.minutes),
                "defensive_actions_per_90": compute_per90(
                    (pm.get("tackles_won") or 0) + (pm.get("interceptions") or 0)
                    if "tackles_won" in pm or "interceptions" in pm
                    else None,
                    pss.minutes,
                ),
                "composite_percentile": exp["composite_percentile"],
                "expectations_classification": exp["classification"],
                "current_form": form_data["form"]["classification"],
                "market_value_eur": latest_mv.value_eur if latest_mv else None,
                "latest_transfer_fee_eur": latest_tr.fee_eur if latest_tr else None,
                "percentiles": pct_by_key,
                "axis_values": val_by_key,
            }
        )

    # Build Recharts-ready radar rows: [{axis: "Goals / 90", "Player A": 88, "Player B": 72}, ...]
    radar_data: list[dict[str, Any]] = []
    for spec in radar_specs:
        row: dict[str, Any] = {"axis": spec.label, "key": spec.key}
        for prof in profiles:
            row[prof["player_name"]] = prof["percentiles"].get(spec.key, 0.0)
        radar_data.append(row)

    # Contextual disclaimers (Section 13)
    limitations: list[str] = []
    if len(competitions_seen) > 1:
        limitations.append(
            f"Cross-competition comparison ({', '.join(sorted(competitions_seen))}): "
            "league pace, tactical styles, and sample lengths differ across competitions."
        )
    if len(positions_seen) > 1:
        limitations.append(
            f"Cross-position comparison ({', '.join(sorted(positions_seen))}): "
            f"all players are projected onto the {shared_pos} ({CANONICAL_POSITIONS.get(shared_pos)}) evaluation framework."
        )
    if len(sources_seen) > 1:
        limitations.append(
            f"Multiple data providers involved ({', '.join(sorted(sources_seen))}): "
            "expected-goal models differ across providers."
        )
    mins_list = [p["minutes"] or 0 for p in profiles]
    if mins_list and (min(mins_list) < 450 or (max(mins_list) > 0 and min(mins_list) / max(mins_list) < 0.4)):
        limitations.append(
            "Significant playing-time disparity detected among compared players; per-90 rates for smaller-minute samples carry higher variance."
        )

    return {
        "evaluation_position": shared_pos,
        "evaluation_position_label": CANONICAL_POSITIONS.get(shared_pos, shared_pos),
        "players": profiles,
        "radar_data": radar_data,
        "limitations": limitations,
    }
