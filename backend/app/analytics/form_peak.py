from typing import Any

import numpy as np
from sqlalchemy import asc, desc, select
from sqlalchemy.orm import Session

from app.analytics.expectations import POSITION_EVALUATION_SPECS, extract_metric_value
from app.models.entities import (
    Competition,
    MarketValue,
    Player,
    PlayerMatchStat,
    PlayerSeasonSummary,
    Season,
    Transfer,
)
from app.providers.base import CANONICAL_POSITIONS
from app.validation.validator import compute_per90


def _match_position_index(row: PlayerMatchStat, pos: str) -> float:
    """
    Transparent, deterministic per-90 match performance index tailored to position.
    Never relies solely on goals/assists; weights underlying involvement, progression, and defending.
    """
    mins = max(15, row.minutes or 0)
    scale = 90.0 / float(mins)
    pm = row.position_metrics or {}

    goals = float(row.goals or 0) * scale
    assists = float(row.assists or 0) * scale
    xg = float(row.xg or 0.0) * scale
    xa = float(row.xa or 0.0) * scale
    kp = float(row.key_passes or 0) * scale
    shots = float(row.shots or 0) * scale

    prog_p = float(pm.get("progressive_passes", 0)) * scale
    prog_c = float(pm.get("progressive_carries", 0)) * scale
    tackles_w = float(pm.get("tackles_won", 0)) * scale
    ints = float(pm.get("interceptions", 0)) * scale
    clear = float(pm.get("clearances", 0)) * scale
    blocks = float(pm.get("blocks", 0)) * scale
    recov = float(pm.get("ball_recoveries", 0)) * scale
    dribbles = float(pm.get("dribbles_completed", 0)) * scale
    box_t = float(pm.get("touches_in_box", 0)) * scale
    pass_att = float(pm.get("passes_attempted", 0))
    pass_cmp = float(pm.get("passes_completed", 0))
    pass_acc = (pass_cmp / pass_att) if pass_att > 0 else 0.75

    if pos == "GK":
        saves = float(pm.get("gk_saves", 0)) * scale
        conceded = float(pm.get("gk_goals_conceded", 0)) * scale
        cs = float(pm.get("clean_sheet", 0))
        sweeper = float(pm.get("gk_sweeper_actions", 0)) * scale
        return round(5.0 + saves * 0.45 + cs * 1.4 + sweeper * 0.3 + pass_acc * 1.2 - conceded * 1.1, 3)

    if pos == "CB":
        return round(
            4.5 + tackles_w * 0.45 + ints * 0.5 + clear * 0.18 + blocks * 0.35 + prog_p * 0.25 + pass_acc * 1.5,
            3,
        )

    if pos == "FB":
        return round(
            4.5 + tackles_w * 0.35 + ints * 0.35 + recov * 0.14 + prog_p * 0.28 + prog_c * 0.32 + xa * 2.2 + kp * 0.35,
            3,
        )

    if pos == "CDM":
        return round(
            4.5 + tackles_w * 0.42 + ints * 0.42 + recov * 0.16 + prog_p * 0.3 + prog_c * 0.22 + pass_acc * 1.6,
            3,
        )

    if pos == "CM":
        return round(
            4.5 + prog_p * 0.32 + prog_c * 0.28 + xa * 2.0 + kp * 0.35 + recov * 0.14 + tackles_w * 0.25 + xg * 1.2,
            3,
        )

    if pos == "CAM":
        return round(
            4.2 + xg * 2.2 + xa * 2.5 + goals * 0.9 + assists * 0.7 + kp * 0.38 + prog_p * 0.22 + prog_c * 0.25 + dribbles * 0.3,
            3,
        )

    if pos == "W":
        return round(
            4.2 + xg * 2.4 + xa * 2.2 + goals * 0.95 + assists * 0.7 + dribbles * 0.38 + prog_c * 0.28 + box_t * 0.12,
            3,
        )

    # ST / CF
    return round(
        4.2 + xg * 2.8 + goals * 1.2 + xa * 1.6 + assists * 0.6 + shots * 0.25 + box_t * 0.14,
        3,
    )


def _aggregate_window(rows: list[PlayerMatchStat], pos: str) -> dict[str, Any]:
    if not rows:
        return {"matches": 0, "minutes": 0, "index_avg": None}

    total_mins = sum(r.minutes or 0 for r in rows)
    total_goals = sum(r.goals or 0 for r in rows)
    total_assists = sum(r.assists or 0 for r in rows)
    total_shots = sum(r.shots or 0 for r in rows)
    total_kp = sum(r.key_passes or 0 for r in rows)
    total_xg = round(sum(r.xg or 0.0 for r in rows), 3)
    total_xa = round(sum(r.xa or 0.0 for r in rows), 3)

    prog_p = sum(int((r.position_metrics or {}).get("progressive_passes", 0)) for r in rows)
    prog_c = sum(int((r.position_metrics or {}).get("progressive_carries", 0)) for r in rows)
    tackles_w = sum(int((r.position_metrics or {}).get("tackles_won", 0)) for r in rows)
    ints = sum(int((r.position_metrics or {}).get("interceptions", 0)) for r in rows)
    gk_saves = sum(int((r.position_metrics or {}).get("gk_saves", 0)) for r in rows)
    gk_conc = sum(int((r.position_metrics or {}).get("gk_goals_conceded", 0)) for r in rows)
    clean_sheets = sum(int((r.position_metrics or {}).get("clean_sheet", 0)) for r in rows)

    # Minutes-weighted average of per-match positional index
    weights = [max(10, r.minutes or 0) for r in rows]
    scores = [_match_position_index(r, pos) for r in rows]
    index_avg = round(float(np.average(scores, weights=weights)), 2)

    dates = [r.match_date for r in rows if r.match_date is not None]
    start_date = min(dates).date().isoformat() if dates else None
    end_date = max(dates).date().isoformat() if dates else None

    return {
        "matches": len(rows),
        "minutes": total_mins,
        "date_from": start_date,
        "date_to": end_date,
        "index_avg": index_avg,
        "goals": total_goals,
        "assists": total_assists,
        "shots": total_shots,
        "key_passes": total_kp,
        "xg": total_xg,
        "xa": total_xa,
        "goals_per_90": compute_per90(total_goals, total_mins),
        "assists_per_90": compute_per90(total_assists, total_mins),
        "xg_per_90": compute_per90(total_xg, total_mins),
        "xa_per_90": compute_per90(total_xa, total_mins),
        "progressive_passes_per_90": compute_per90(prog_p, total_mins),
        "progressive_carries_per_90": compute_per90(prog_c, total_mins),
        "defensive_actions_per_90": compute_per90(tackles_w + ints, total_mins),
        "gk_saves": gk_saves if pos == "GK" else None,
        "gk_goals_conceded": gk_conc if pos == "GK" else None,
        "clean_sheets": clean_sheets if pos == "GK" else None,
    }


def _classify_form(recent_idx: float | None, baseline_idx: float | None) -> tuple[str, float | None]:
    if recent_idx is None or baseline_idx is None or baseline_idx <= 0:
        return "Insufficient data", None
    pct_diff = round(((recent_idx - baseline_idx) / baseline_idx) * 100.0, 1)
    if pct_diff >= 15.0:
        return "Excellent form", pct_diff
    if pct_diff >= 5.0:
        return "Good form", pct_diff
    if pct_diff >= -6.0:
        return "Average form", pct_diff
    if pct_diff >= -16.0:
        return "Below-average form", pct_diff
    return "Poor form", pct_diff


def _best_sustained_stretch(
    matches: list[PlayerMatchStat], window: int, pos: str
) -> dict[str, Any] | None:
    if len(matches) < window:
        return None
    best: dict[str, Any] | None = None
    best_score = -1e9
    for i in range(0, len(matches) - window + 1):
        chunk = matches[i : i + window]
        total_mins = sum(r.minutes or 0 for r in chunk)
        if total_mins < window * 30:  # Require meaningful playing time in the stretch
            continue
        agg = _aggregate_window(chunk, pos)
        if agg["index_avg"] is not None and agg["index_avg"] > best_score:
            best_score = agg["index_avg"]
            best = agg
    return best


def compute_form_and_peak(
    db: Session,
    *,
    player_id: int,
    season_year: int | None = None,
    window: int = 5,
    position_override: str | None = None,
) -> dict[str, Any]:
    """
    Phase 7 Current Form, Career Peak, Development Trajectory, and Career Timeline Engine.
    """
    player = db.get(Player, player_id)
    if player is None:
        raise ValueError(f"Player {player_id} not found.")

    evaluated_pos = (
        position_override.upper()
        if position_override and position_override.upper() in CANONICAL_POSITIONS
        else (player.primary_position or "ST")
    )

    all_matches = db.execute(
        select(PlayerMatchStat)
        .where(PlayerMatchStat.player_id == player_id)
        .order_by(asc(PlayerMatchStat.match_date), asc(PlayerMatchStat.id))
    ).scalars().all()

    # Season-scoped matches if season_year provided
    season_matches = all_matches
    if season_year is not None:
        season_rows = db.execute(
            select(PlayerMatchStat)
            .join(Season, PlayerMatchStat.season_id == Season.id)
            .where(PlayerMatchStat.player_id == player_id, Season.start_year == season_year)
            .order_by(asc(PlayerMatchStat.match_date), asc(PlayerMatchStat.id))
        ).scalars().all()
        if season_rows:
            season_matches = season_rows

    effective_window = max(1, min(window, len(all_matches))) if all_matches else 0
    recent_slice = all_matches[-effective_window:] if effective_window else []
    prev_slice = (
        all_matches[-(effective_window * 2) : -effective_window]
        if len(all_matches) >= effective_window * 2 and effective_window > 0
        else []
    )

    recent_agg = _aggregate_window(recent_slice, evaluated_pos)
    prev_agg = _aggregate_window(prev_slice, evaluated_pos) if prev_slice else None
    season_agg = _aggregate_window(season_matches, evaluated_pos)
    career_agg = _aggregate_window(all_matches, evaluated_pos)

    baseline_idx = season_agg.get("index_avg") or career_agg.get("index_avg")
    form_label, vs_season_pct = _classify_form(recent_agg.get("index_avg"), baseline_idx)
    _, vs_prev_pct = _classify_form(
        recent_agg.get("index_avg"), prev_agg.get("index_avg") if prev_agg else None
    )

    # Home vs Away split in recent window
    home_recent = [r for r in recent_slice if r.venue == "Home"]
    away_recent = [r for r in recent_slice if r.venue == "Away"]

    # Rolling per-match series for charting
    rolling_series: list[dict[str, Any]] = []
    for idx, m in enumerate(all_matches):
        m_score = _match_position_index(m, evaluated_pos)
        roll_chunk = all_matches[max(0, idx - 4) : idx + 1]
        roll_avg = round(float(np.mean([_match_position_index(r, evaluated_pos) for r in roll_chunk])), 2)
        rolling_series.append(
            {
                "match_id": m.match_id,
                "date": m.match_date.date().isoformat() if m.match_date else None,
                "opponent": m.opponent_name,
                "venue": m.venue,
                "minutes": m.minutes,
                "match_index": m_score,
                "rolling_5_index": roll_avg,
                "xg": round(m.xg or 0.0, 2),
                "xa": round(m.xa or 0.0, 2),
                "goals": m.goals or 0,
            }
        )

    # Best sustained stretches
    best_5 = _best_sustained_stretch(all_matches, 5, evaluated_pos)
    best_10 = _best_sustained_stretch(all_matches, 10, evaluated_pos)
    best_20 = _best_sustained_stretch(all_matches, 20, evaluated_pos)

    # Best calendar year from matches
    by_year: dict[int, list[PlayerMatchStat]] = {}
    for m in all_matches:
        if m.match_date:
            by_year.setdefault(m.match_date.year, []).append(m)
    calendar_years = [
        {"year": yr, **_aggregate_window(rows, evaluated_pos)}
        for yr, rows in sorted(by_year.items())
        if sum(r.minutes or 0 for r in rows) >= 180
    ]
    best_calendar_year = (
        max(calendar_years, key=lambda x: x["index_avg"] or -1) if calendar_years else None
    )

    # Season-by-season summaries for Peak vs Current comparison & Career Timeline
    summary_rows = db.execute(
        select(PlayerSeasonSummary, Season, Competition)
        .join(Season, PlayerSeasonSummary.season_id == Season.id)
        .join(Competition, Season.competition_id == Competition.id)
        .where(PlayerSeasonSummary.player_id == player_id)
        .order_by(desc(Season.start_year), desc(PlayerSeasonSummary.minutes))
    ).all()

    specs = POSITION_EVALUATION_SPECS.get(evaluated_pos, POSITION_EVALUATION_SPECS["ST"])

    def _season_strength(pss: PlayerSeasonSummary) -> float:
        vals = [v for v in (extract_metric_value(pss, sp) for sp in specs) if v is not None]
        # Simple positive weighted activity score favoring meaningful sample sizes
        mins_factor = min(1.0, (pss.minutes or 0) / 450.0)
        return round((sum(vals) / max(1, len(vals))) * mins_factor, 4) if vals else 0.0

    season_entries: list[dict[str, Any]] = []
    for pss, season, comp in summary_rows:
        score = _season_strength(pss)
        season_entries.append(
            {
                "season_year": season.start_year,
                "season_label": season.label,
                "competition_code": comp.code,
                "competition_name": comp.name,
                "team_name": pss.team_name,
                "position": pss.canonical_position,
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
                "season_score": score,
                "source": pss.source,
                "_pss": pss,
            }
        )

    eligible_seasons = [s for s in season_entries if (s["minutes"] or 0) >= 180] or season_entries
    best_season_entry = (
        max(eligible_seasons, key=lambda x: x["season_score"]) if eligible_seasons else None
    )
    current_season_entry = (
        next((s for s in season_entries if s["season_year"] == season_year), None)
        if season_year is not None
        else (season_entries[0] if season_entries else None)
    )
    if current_season_entry is None and season_entries:
        current_season_entry = season_entries[0]

    # Peak vs Current Season Comparison Table (Section 12)
    peak_vs_current: list[dict[str, Any]] = []
    if best_season_entry and current_season_entry:
        peak_pss = best_season_entry["_pss"]
        curr_pss = current_season_entry["_pss"]
        for spec in specs:
            p_val = extract_metric_value(peak_pss, spec)
            c_val = extract_metric_value(curr_pss, spec)
            if p_val is None and c_val is None:
                continue
            diff = round(c_val - p_val, 3) if p_val is not None and c_val is not None else None
            peak_vs_current.append(
                {
                    "metric": spec.label,
                    "unit": spec.unit,
                    "career_peak": round(p_val, 3) if p_val is not None else None,
                    "current_season": round(c_val, 3) if c_val is not None else None,
                    "difference": diff,
                }
            )

    # Development Trajectory (strictly honest about limited historical archive!)
    distinct_years = sorted({s["season_year"] for s in season_entries})
    if len(distinct_years) < 2:
        trajectory = {
            "stage": "Insufficient longitudinal history",
            "confidence": "Limited",
            "explanation": (
                f"Only {len(distinct_years)} competition season(s) are currently archived in the database "
                f"({', '.join(str(y) for y in distinct_years) or 'none'}). "
                "Multi-season trajectory claims require at least 2–3 full seasons of historical coverage."
            ),
        }
    else:
        latest_s = season_entries[0]
        prev_s = season_entries[1]
        delta_score = latest_s["season_score"] - prev_s["season_score"]
        if best_season_entry and latest_s["season_year"] == best_season_entry["season_year"]:
            stage = "At or near recorded peak"
        elif delta_score > 0.15:
            stage = "Improving / Approaching peak"
        elif delta_score < -0.15:
            stage = "Below prior recorded peak"
        else:
            stage = "Stable output across recorded periods"
        trajectory = {
            "stage": stage,
            "confidence": "Moderate" if len(distinct_years) >= 3 else "Limited",
            "explanation": (
                f"Analytical interpretation based on {len(season_entries)} synced competition stints "
                f"spanning {distinct_years[0]}–{distinct_years[-1]}. Accounts for available archived data only "
                "and is not a definitive physical or career-wide claim."
            ),
        }

    # Build unified Career Timeline (seasons + transfers + peak valuations)
    transfers = db.execute(
        select(Transfer).where(Transfer.player_id == player_id).order_by(desc(Transfer.transfer_date))
    ).scalars().all()
    valuations = db.execute(
        select(MarketValue)
        .where(MarketValue.player_id == player_id)
        .order_by(desc(MarketValue.observation_date))
    ).scalars().all()

    timeline: list[dict[str, Any]] = []
    for s in season_entries:
        is_peak = (
            best_season_entry is not None
            and s["season_year"] == best_season_entry["season_year"]
            and s["competition_code"] == best_season_entry["competition_code"]
        )
        timeline.append(
            {
                "type": "season",
                "date": f"{s['season_year']}-08-01",
                "season_year": s["season_year"],
                "title": f"{s['season_label']} · {s['competition_name']}",
                "club": s["team_name"],
                "position": s["position"],
                "is_peak": is_peak,
                "details": (
                    f"{s['matches'] or 0} apps ({s['minutes'] or 0}') · "
                    f"{s['goals'] or 0}G {s['assists'] or 0}A · "
                    f"{s['xg'] if s['xg'] is not None else '—'} xG"
                ),
            }
        )
    for t in transfers:
        if t.transfer_date:
            fee_str = (
                f"€{t.fee_eur / 1e6:.1f}M ({t.fee_reliability})"
                if t.fee_eur and t.fee_eur > 0
                else (t.fee_type or "transfer")
            )
            timeline.append(
                {
                    "type": "transfer",
                    "date": t.transfer_date.isoformat(),
                    "season_year": t.transfer_date.year,
                    "title": f"Transfer: {t.from_club or '?'} → {t.to_club or '?'}",
                    "club": t.to_club,
                    "position": None,
                    "is_peak": False,
                    "details": f"Fee: {fee_str} · Source: {t.source}",
                }
            )
    if valuations:
        peak_mv = max(valuations, key=lambda v: v.value_eur)
        timeline.append(
            {
                "type": "milestone",
                "date": peak_mv.observation_date.isoformat(),
                "season_year": peak_mv.observation_date.year,
                "title": f"Peak Estimated Market Value: €{peak_mv.value_eur / 1e6:.1f}M",
                "club": peak_mv.club_at_date,
                "position": None,
                "is_peak": True,
                "details": f"Estimated valuation milestone ({peak_mv.source})",
            }
        )

    timeline.sort(key=lambda item: item["date"] or "", reverse=True)

    # Strip private ORM pointer before returning
    clean_best_season = (
        {k: v for k, v in best_season_entry.items() if k != "_pss"} if best_season_entry else None
    )
    clean_current_season = (
        {k: v for k, v in current_season_entry.items() if k != "_pss"} if current_season_entry else None
    )

    return {
        "player_id": player.id,
        "player_name": player.full_name,
        "position_evaluated": evaluated_pos,
        "position_label": CANONICAL_POSITIONS.get(evaluated_pos, evaluated_pos),
        "form": {
            "requested_window": window,
            "actual_window": effective_window,
            "classification": form_label,
            "vs_season_pct": vs_season_pct,
            "vs_previous_window_pct": vs_prev_pct,
            "recent": recent_agg,
            "previous_window": prev_agg,
            "season_average": season_agg,
            "career_recorded_average": career_agg,
            "venue_split": {
                "home_matches": len(home_recent),
                "away_matches": len(away_recent),
                "home_index": _aggregate_window(home_recent, evaluated_pos).get("index_avg")
                if home_recent
                else None,
                "away_index": _aggregate_window(away_recent, evaluated_pos).get("index_avg")
                if away_recent
                else None,
            },
            "note": (
                f"Form evaluated via position-specific match index ({evaluated_pos}) weighted by minutes played. "
                + (
                    f"Only {effective_window} recorded matches available (requested {window})."
                    if effective_window < window
                    else ""
                )
            ).strip(),
        },
        "rolling_series": rolling_series,
        "career_peak": {
            "best_season": clean_best_season,
            "current_season": clean_current_season,
            "best_calendar_year": best_calendar_year,
            "best_5_match_stretch": best_5,
            "best_10_match_stretch": best_10,
            "best_20_match_stretch": best_20,
            "peak_vs_current": peak_vs_current,
            "trajectory": trajectory,
            "coverage_note": (
                f"Peak identification spans {len(all_matches)} archived matches across "
                f"{len(season_entries)} synced competition stint(s). Historical seasons outside "
                "synced providers are not included."
            ),
        },
        "timeline": timeline,
    }
