import math
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.analytics.tactical import _lookup_xt
from app.models.entities import (
    Competition,
    Event,
    Match,
    Player,
    PlayerMatchStat,
    Season,
    Shot,
)

DEFENSIVE_METRICS: list[tuple[str, str]] = [
    ("tackles", "Tackles"),
    ("tackles_won", "Tackles Won"),
    ("interceptions", "Interceptions"),
    ("pressures", "Pressures"),
    ("clearances", "Clearances"),
    ("ball_recoveries", "Ball Recoveries"),
]

GAME_STATES = ("Drawing", "Leading", "Trailing")


def statsbomb_padj_multiplier(team_pass_share: float) -> float:
    """
    Published StatsBomb Possession-Adjustment (PAdj) Sigmoid Multiplier:
        M(p) = 2 / (1 + exp(-10 * (p - 0.5)))
    Normalizes defensive volume to a neutral 50% possession baseline:
    - p = 0.50 -> 1.000x (neutral)
    - p > 0.50 (dominant possession, fewer defensive opportunities) -> > 1.0x (bounded < 2.0x)
    - p < 0.50 (low-block team, more defensive opportunities) -> < 1.0x (bounded > 0.0x)
    """
    p = max(0.05, min(0.95, float(team_pass_share)))
    return 2.0 / (1.0 + math.exp(-10.0 * (p - 0.5)))


def _score_before_minute(
    goal_events: list[tuple[int, int, str]],
    *,
    minute: int,
    shot_id: int | None,
    team_venue: str,
) -> str:
    """
    Determine the team's game state ('Leading', 'Drawing', 'Trailing') strictly PRIOR
    to an event at `minute`. If `shot_id` is given (for a shot itself), excludes that shot
    and any later shots at the same minute.
    """
    team_goals = 0
    opp_goals = 0
    for g_min, g_shot_id, g_venue in goal_events:
        if g_min > minute:
            break
        if g_min == minute:
            # Exclude the shot itself or any goal with >= shot_id at the same minute
            if shot_id is not None and g_shot_id >= shot_id:
                continue
            # For non-shot events in the exact same minute as a goal, treat goal as not yet scored
            if shot_id is None:
                continue
        if g_venue == team_venue:
            team_goals += 1
        else:
            opp_goals += 1

    if team_goals > opp_goals:
        return "Leading"
    if team_goals < opp_goals:
        return "Trailing"
    return "Drawing"


def _compute_match_state_minutes(
    goal_events: list[tuple[int, int, str]],
    *,
    team_venue: str,
    match_end: int = 90,
) -> dict[str, int]:
    """Compute exact minutes spent in Leading / Drawing / Trailing for a match."""
    state_mins = {"Drawing": 0, "Leading": 0, "Trailing": 0}
    cur_t = 0
    t_goals = 0
    o_goals = 0
    end_t = max(90, match_end)

    for g_min, _sid, g_venue in goal_events:
        g_clamped = max(cur_t, min(end_t, g_min))
        dur = g_clamped - cur_t
        if dur > 0:
            state = "Leading" if t_goals > o_goals else ("Trailing" if t_goals < o_goals else "Drawing")
            state_mins[state] += dur
        cur_t = g_clamped
        if g_venue == team_venue:
            t_goals += 1
        else:
            o_goals += 1

    if cur_t < end_t:
        state = "Leading" if t_goals > o_goals else ("Trailing" if t_goals < o_goals else "Drawing")
        state_mins[state] += end_t - cur_t

    return state_mins


def compute_context_adjusted_profile(
    db: Session,
    *,
    player_id: int,
    season_year: int,
    competition_code: str | None = None,
) -> dict[str, Any]:
    """
    Research-grade Context Adjustment Engine:
    1. Possession-Adjusted (PAdj) defensive metrics computed match-by-match using team pass share
       and the StatsBomb sigmoid multiplier.
    2. Game-State Splits (Drawing / Leading / Trailing) reconstructed from verified match goal
       timestamps, covering shooting, xG, progression, xT added, and defensive actions.
    """
    player = db.get(Player, player_id)
    if player is None:
        raise ValueError(f"Player {player_id} not found.")

    pms_stmt = (
        select(PlayerMatchStat, Match, Season, Competition)
        .join(Match, PlayerMatchStat.match_id == Match.id)
        .join(Season, PlayerMatchStat.season_id == Season.id)
        .join(Competition, Season.competition_id == Competition.id)
        .where(
            PlayerMatchStat.player_id == player_id,
            Season.start_year == season_year,
        )
        .order_by(Match.match_date, Match.id)
    )
    if competition_code:
        pms_stmt = pms_stmt.where(Competition.code == competition_code)

    pms_rows = db.execute(pms_stmt).all()
    if not pms_rows:
        return {
            "player_id": player.id,
            "player_name": player.full_name,
            "season_year": season_year,
            "competition_code": competition_code,
            "matches_analyzed": 0,
            "minutes_analyzed": 0,
            "padj": None,
            "game_states": None,
            "insights": [],
            "methodology_notes": ["No match-level records found for this player/season scope."],
        }

    # If multiple competitions exist in the same year and none specified, isolate the primary (most minutes)
    if not competition_code:
        mins_by_comp: dict[str, int] = {}
        for pms, _m, _s, comp in pms_rows:
            mins_by_comp[comp.code] = mins_by_comp.get(comp.code, 0) + (pms.minutes or 0)
        primary_comp = max(mins_by_comp, key=mins_by_comp.get)
        pms_rows = [r for r in pms_rows if r[3].code == primary_comp]

    comp_code = pms_rows[0][3].code
    comp_name = pms_rows[0][3].name
    season_label = pms_rows[0][2].label

    match_ids = [m.id for _pms, m, _s, _c in pms_rows]

    # Batch-load all PlayerMatchStats for those matches to compute exact per-match team pass share
    all_match_pms = db.execute(
        select(PlayerMatchStat).where(PlayerMatchStat.match_id.in_(match_ids))
    ).scalars().all()

    passes_by_match_venue: dict[int, dict[str, int]] = {}
    for row in all_match_pms:
        venue = row.venue or "Home"
        pm = row.position_metrics or {}
        pa = int(pm.get("passes_attempted") or 0)
        bucket = passes_by_match_venue.setdefault(row.match_id, {"Home": 0, "Away": 0})
        bucket[venue] = bucket.get(venue, 0) + pa

    # Batch-load all goal shots in these matches to reconstruct exact minute-by-minute scorelines
    all_goal_shots = db.execute(
        select(Shot)
        .where(Shot.match_id.in_(match_ids), Shot.outcome == "Goal")
        .order_by(Shot.match_id, Shot.minute, Shot.id)
    ).scalars().all()

    goals_by_match: dict[int, list[tuple[int, int, str]]] = {}
    for gs in all_goal_shots:
        if gs.match_id is None:
            continue
        goals_by_match.setdefault(gs.match_id, []).append(
            (int(gs.minute or 0), gs.id, gs.venue or "Home")
        )

    # Batch-load this player's shots and events in those matches
    player_shots = db.execute(
        select(Shot)
        .where(Shot.player_id == player_id, Shot.match_id.in_(match_ids))
        .order_by(Shot.match_id, Shot.minute, Shot.id)
    ).scalars().all()
    shots_by_match: dict[int, list[Shot]] = {}
    for s in player_shots:
        if s.match_id is not None:
            shots_by_match.setdefault(s.match_id, []).append(s)

    player_events = db.execute(
        select(Event)
        .where(Event.player_id == player_id, Event.match_id.in_(match_ids))
        .order_by(Event.match_id, Event.minute, Event.id)
    ).scalars().all()
    events_by_match: dict[int, list[Event]] = {}
    for ev in player_events:
        if ev.match_id is not None:
            events_by_match.setdefault(ev.match_id, []).append(ev)

    # --- 1. Accumulate Match-by-Match PAdj Defensive Totals & Possession Context ---
    total_minutes = 0
    weighted_poss_num = 0.0
    weighted_mult_num = 0.0
    matches_with_poss = 0

    raw_totals: dict[str, float] = {k: 0.0 for k, _ in DEFENSIVE_METRICS}
    padj_totals: dict[str, float] = {k: 0.0 for k, _ in DEFENSIVE_METRICS}
    match_possession_series: list[dict[str, Any]] = []

    # --- 2. Accumulate Game-State Buckets ---
    state_buckets: dict[str, dict[str, float]] = {
        st: {
            "est_minutes": 0.0,
            "shots": 0.0,
            "goals": 0.0,
            "xg": 0.0,
            "key_passes": 0.0,
            "xa": 0.0,
            "progressive_passes": 0.0,
            "progressive_carries": 0.0,
            "xt_added": 0.0,
            "defensive_actions": 0.0,
            "total_events": 0.0,
        }
        for st in GAME_STATES
    }
    own_goal_discrepancy_matches = 0
    full_match_count = 0

    for pms, match, _season, _comp in pms_rows:
        mins = int(pms.minutes or 0)
        if mins <= 0:
            continue
        total_minutes += mins
        venue = pms.venue or "Home"
        opp_venue = "Away" if venue == "Home" else "Home"

        # Possession share from verified match passes
        pv = passes_by_match_venue.get(match.id, {"Home": 0, "Away": 0})
        t_passes = pv.get(venue, 0)
        o_passes = pv.get(opp_venue, 0)
        total_passes = t_passes + o_passes

        if total_passes > 0:
            pass_share = t_passes / total_passes
            mult = statsbomb_padj_multiplier(pass_share)
            weighted_poss_num += pass_share * mins
            weighted_mult_num += mult * mins
            matches_with_poss += 1
        else:
            pass_share = 0.5
            mult = 1.0

        pm = pms.position_metrics or {}
        for key, _label in DEFENSIVE_METRICS:
            val = float(pm.get(key) or 0.0)
            raw_totals[key] += val
            padj_totals[key] += val * mult

        raw_ti = float(pm.get("tackles") or 0.0) + float(pm.get("interceptions") or 0.0)
        match_possession_series.append(
            {
                "match_id": match.id,
                "date": match.match_date.isoformat()[:10] if match.match_date else None,
                "opponent": pms.opponent_name or (match.away_team_name if venue == "Home" else match.home_team_name),
                "venue": venue,
                "minutes": mins,
                "team_possession_pct": round(pass_share * 100.0, 1),
                "padj_multiplier": round(mult, 3),
                "raw_tackles_int": int(raw_ti),
                "padj_tackles_int": round(raw_ti * mult, 2),
                "raw_pressures": int(pm.get("pressures") or 0),
                "padj_pressures": round(float(pm.get("pressures") or 0.0) * mult, 2),
            }
        )

        # Game-state timeline for this match
        match_goals = goals_by_match.get(match.id, [])
        rec_h = sum(1 for _, _, v in match_goals if v == "Home")
        rec_a = sum(1 for _, _, v in match_goals if v == "Away")
        if (
            match.home_goals is not None
            and match.away_goals is not None
            and (rec_h != match.home_goals or rec_a != match.away_goals)
        ):
            own_goal_discrepancy_matches += 1

        max_m = max([90] + [g[0] for g in match_goals] + [mins])
        match_state_mins = _compute_match_state_minutes(
            match_goals, team_venue=venue, match_end=max_m
        )
        appearance_frac = min(1.0, mins / float(max(90, max_m)))
        if appearance_frac >= 0.92:
            full_match_count += 1
        for st in GAME_STATES:
            state_buckets[st]["est_minutes"] += match_state_mins[st] * appearance_frac

        # Attribute player shots to game states
        for sh in shots_by_match.get(match.id, []):
            st = _score_before_minute(
                match_goals,
                minute=int(sh.minute or 0),
                shot_id=sh.id,
                team_venue=venue,
            )
            b = state_buckets[st]
            b["shots"] += 1.0
            b["xg"] += float(sh.xg or 0.0)
            if sh.outcome == "Goal":
                b["goals"] += 1.0

        # Attribute player events (progression, xT, defensive actions) to game states
        for ev in events_by_match.get(match.id, []):
            st = _score_before_minute(
                match_goals,
                minute=int(ev.minute or 0),
                shot_id=None,
                team_venue=venue,
            )
            b = state_buckets[st]
            b["total_events"] += 1.0
            q = ev.qualifiers or {}

            if ev.event_type == "Pass":
                if q.get("progressive"):
                    b["progressive_passes"] += 1.0
                if q.get("key_pass"):
                    b["key_passes"] += 1.0
                    b["xa"] += float(q.get("xa") or 0.0)
            elif ev.event_type == "ProgressiveCarry":
                b["progressive_carries"] += 1.0
            elif ev.event_type in {"Tackle", "Interception", "BallRecovery"}:
                b["defensive_actions"] += 1.0

            if (
                ev.event_type in {"Pass", "ProgressiveCarry"}
                and ev.outcome == "Complete"
                and ev.norm_x is not None
                and ev.norm_y is not None
                and ev.end_norm_x is not None
                and ev.end_norm_y is not None
            ):
                d_xt = _lookup_xt(float(ev.end_norm_x), float(ev.end_norm_y)) - _lookup_xt(
                    float(ev.norm_x), float(ev.norm_y)
                )
                if d_xt > 0:
                    b["xt_added"] += d_xt

    # Build PAdj metrics table
    avg_poss = (weighted_poss_num / total_minutes) if total_minutes > 0 else 0.5
    eff_mult = (weighted_mult_num / total_minutes) if total_minutes > 0 else 1.0
    per90_scale = (90.0 / total_minutes) if total_minutes > 0 else 0.0

    padj_rows: list[dict[str, Any]] = []
    # Combined Tackles + Interceptions first (classic defensive volume anchor)
    raw_ti_tot = raw_totals["tackles"] + raw_totals["interceptions"]
    padj_ti_tot = padj_totals["tackles"] + padj_totals["interceptions"]
    combined_entries = [
        ("tackles_plus_interceptions", "Tackles + Interceptions", raw_ti_tot, padj_ti_tot)
    ] + [
        (key, label, raw_totals[key], padj_totals[key]) for key, label in DEFENSIVE_METRICS
    ]

    for key, label, r_tot, p_tot in combined_entries:
        r_90 = round(r_tot * per90_scale, 2) if total_minutes > 0 else None
        p_90 = round(p_tot * per90_scale, 2) if total_minutes > 0 else None
        delta_90 = round(p_90 - r_90, 2) if r_90 is not None and p_90 is not None else None
        pct_shift = (
            round(((p_tot - r_tot) / r_tot) * 100.0, 1) if r_tot > 0 else None
        )
        padj_rows.append(
            {
                "key": key,
                "label": label,
                "raw_total": round(r_tot, 1),
                "padj_total": round(p_tot, 1),
                "raw_per_90": r_90,
                "padj_per_90": p_90,
                "delta_per_90": delta_90,
                "pct_shift": pct_shift,
            }
        )

    # Build Game-State Splits output
    game_state_rows: list[dict[str, Any]] = []
    total_est_mins = sum(state_buckets[st]["est_minutes"] for st in GAME_STATES)
    for st in GAME_STATES:
        b = state_buckets[st]
        em = round(b["est_minutes"], 1)
        share_pct = round((b["est_minutes"] / total_est_mins) * 100.0, 1) if total_est_mins > 0 else 0.0
        can_rate = b["est_minutes"] >= 25.0
        st_scale = (90.0 / b["est_minutes"]) if can_rate else 0.0
        prog_total = int(b["progressive_passes"] + b["progressive_carries"])
        shots_int = int(b["shots"])
        goals_int = int(b["goals"])

        game_state_rows.append(
            {
                "state": st,
                "est_minutes": em,
                "minute_share_pct": share_pct,
                "shots": shots_int,
                "goals": goals_int,
                "xg": round(b["xg"], 2),
                "xg_per_shot": round(b["xg"] / shots_int, 3) if shots_int > 0 else None,
                "key_passes": int(b["key_passes"]),
                "xa": round(b["xa"], 2),
                "progressive_actions": prog_total,
                "xt_added": round(b["xt_added"], 3),
                "defensive_actions": int(b["defensive_actions"]),
                "xg_per_90": round(b["xg"] * st_scale, 2) if can_rate else None,
                "xa_per_90": round(b["xa"] * st_scale, 2) if can_rate else None,
                "shots_per_90": round(shots_int * st_scale, 2) if can_rate else None,
                "progressive_per_90": round(prog_total * st_scale, 2) if can_rate else None,
                "xt_per_90": round(b["xt_added"] * st_scale, 3) if can_rate else None,
                "defensive_per_90": round(b["defensive_actions"] * st_scale, 2) if can_rate else None,
                "sample_sufficient": can_rate,
            }
        )

    # Deterministic, evidence-grounded insights
    insights: list[str] = []
    poss_pct = round(avg_poss * 100.0, 1)
    ti_row = padj_rows[0]
    if ti_row["raw_per_90"] is not None and ti_row["padj_per_90"] is not None:
        direction = "higher" if avg_poss >= 0.52 else ("lower" if avg_poss <= 0.48 else "neutral")
        if direction == "higher":
            insights.append(
                f"High-possession team context ({poss_pct}% pass share): raw defensive volume understates workload — "
                f"PAdj lifts Tackles+Interceptions from {ti_row['raw_per_90']:.2f} to {ti_row['padj_per_90']:.2f} per 90 "
                f"({ti_row['pct_shift']:+.1f}%)."
            )
        elif direction == "lower":
            insights.append(
                f"Lower-possession team context ({poss_pct}% pass share): extra out-of-possession defending inflates raw totals — "
                f"PAdj normalizes Tackles+Interceptions from {ti_row['raw_per_90']:.2f} to {ti_row['padj_per_90']:.2f} per 90 "
                f"({ti_row['pct_shift']:+.1f}%)."
            )
        else:
            insights.append(
                f"Balanced possession context ({poss_pct}% pass share): PAdj Tackles+Interceptions ({ti_row['padj_per_90']:.2f}/90) "
                f"closely tracks raw output ({ti_row['raw_per_90']:.2f}/90)."
            )

    draw_row = next(r for r in game_state_rows if r["state"] == "Drawing")
    lead_row = next(r for r in game_state_rows if r["state"] == "Leading")
    trail_row = next(r for r in game_state_rows if r["state"] == "Trailing")

    if draw_row["xg_per_90"] is not None and lead_row["xg_per_90"] is not None:
        insights.append(
            f"Attacking output by score state: {draw_row['xg_per_90']:.2f} xG/90 while Drawing "
            f"({draw_row['goals']}G from {draw_row['shots']} shots) vs {lead_row['xg_per_90']:.2f} xG/90 while Leading."
        )
    if trail_row["sample_sufficient"] and trail_row["progressive_per_90"] is not None and lead_row["progressive_per_90"] is not None:
        insights.append(
            f"Ball progression shifts from {lead_row['progressive_per_90']:.2f}/90 when Leading to "
            f"{trail_row['progressive_per_90']:.2f}/90 when Trailing (chasing the game)."
        )

    methodology_notes = [
        "Possession Share Proxy: computed match-by-match as Team Attempted Passes / Total Match Attempted Passes (standard StatsBomb PAdj methodology).",
        "PAdj Formula: StatsBomb sigmoid M(p) = 2 / (1 + exp(-10 * (p - 0.5))), applied per match and summed across appearances.",
        "Game-State Attribution: every shot and event is assigned to the scoreline strictly prior to that action; per-90 rates require ≥ 25 estimated minutes in that state.",
    ]
    if own_goal_discrepancy_matches > 0:
        methodology_notes.append(
            f"Data Transparency: {own_goal_discrepancy_matches} match(es) had a goal difference between final scoreline and recorded shot goals (typically own goals); game-state timings reflect recorded shot goals."
        )
    if full_match_count < len(pms_rows):
        methodology_notes.append(
            f"Substitution Note: {full_match_count}/{len(pms_rows)} appearances were full matches; for partial appearances, minutes per game state are proportionally allocated from match state duration."
        )

    return {
        "player_id": player.id,
        "player_name": player.full_name,
        "season_year": season_year,
        "season_label": season_label,
        "competition_code": comp_code,
        "competition_name": comp_name,
        "matches_analyzed": len(pms_rows),
        "minutes_analyzed": total_minutes,
        "padj": {
            "formula": "M(p) = 2 / (1 + exp(-10 * (p - 0.5)))",
            "avg_team_possession_pct": poss_pct,
            "effective_multiplier": round(eff_mult, 3),
            "matches_with_possession": matches_with_poss,
            "metrics": padj_rows,
            "match_series": match_possession_series,
        },
        "game_states": {
            "states": game_state_rows,
            "own_goal_discrepancy_matches": own_goal_discrepancy_matches,
        },
        "insights": insights,
        "methodology_notes": methodology_notes,
    }
