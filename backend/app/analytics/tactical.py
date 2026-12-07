import math
from typing import Any

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.analytics.scouting_ml import build_position_feature_matrix
from app.models.entities import (
    Competition,
    Event,
    Match,
    Player,
    PlayerMatchStat,
    Season,
    Shot,
)
from app.providers.base import CANONICAL_POSITIONS, PITCH_LENGTH_M, PITCH_WIDTH_M

# 5-Lane Tactical Pitch Width Boundaries (68m pitch, y=0 top/left -> y=68 bottom/right)
# Left Wing [0..13.84], Left Half-Space [13.84..24.84], Central [24.84..43.16],
# Right Half-Space [43.16..54.16], Right Wing [54.16..68]
LANE_BOUNDS = [
    ("Left Wing", 0.0, 13.84),
    ("Left Half-Space", 13.84, 24.84),
    ("Central Corridor", 24.84, 43.16),
    ("Right Half-Space", 43.16, 54.16),
    ("Right Wing", 54.16, PITCH_WIDTH_M + 0.01),
]


def compute_player_tactical_profile(
    db: Session,
    *,
    player_id: int,
    season_year: int,
) -> dict[str, Any]:
    """
    Deterministic Pass Sonar (12 x 30-degree directional bins) + 5-Lane Pitch Control
    + Pitch Thirds breakdown computed directly from genuine Event coordinates.
    """
    player = db.get(Player, player_id)
    if player is None:
        raise ValueError(f"Player {player_id} not found.")

    events = db.execute(
        select(Event)
        .join(Season, Event.season_id == Season.id)
        .where(Event.player_id == player_id, Season.start_year == season_year)
    ).scalars().all()

    if not events:
        return {
            "player_id": player_id,
            "player_name": player.full_name,
            "season_year": season_year,
            "total_events": 0,
            "pass_sonar": [],
            "lanes": [],
            "thirds": [],
            "zone_14_actions": 0,
        }

    # 1. 12-Sector Pass Sonar (0 deg = straight forward toward opponent goal +x)
    bin_counts = [0] * 12
    bin_lengths = [0.0] * 12
    bin_completed = [0] * 12
    pass_total = 0

    # 2. 5-Lane & Pitch Thirds & Zone 14 (x in [70..88.5], y in [20.16..47.84])
    lane_counts = {name: 0 for name, _, _ in LANE_BOUNDS}
    thirds = {"Defensive Third": 0, "Middle Third": 0, "Attacking Third": 0}
    zone_14 = 0
    located_events = 0

    for ev in events:
        if ev.norm_x is not None and ev.norm_y is not None:
            located_events += 1
            x, y = float(ev.norm_x), float(ev.norm_y)
            for name, lo, hi in LANE_BOUNDS:
                if lo <= y < hi:
                    lane_counts[name] += 1
                    break
            if x < PITCH_LENGTH_M / 3.0:
                thirds["Defensive Third"] += 1
            elif x < (2.0 * PITCH_LENGTH_M) / 3.0:
                thirds["Middle Third"] += 1
            else:
                thirds["Attacking Third"] += 1

            if 70.0 <= x <= 88.5 and 20.16 <= y <= 47.84:
                zone_14 += 1

        if (
            ev.event_type == "Pass"
            and ev.norm_x is not None
            and ev.norm_y is not None
            and ev.end_norm_x is not None
            and ev.end_norm_y is not None
        ):
            dx = float(ev.end_norm_x) - float(ev.norm_x)
            dy = float(ev.end_norm_y) - float(ev.norm_y)
            length_m = math.hypot(dx, dy)
            if length_m < 0.5:
                continue
            pass_total += 1
            # Angle in degrees where 0 = straight ahead (+x), 90 = right (+y), 270 = left (-y)
            angle_deg = (math.degrees(math.atan2(dy, dx)) + 360.0) % 360.0
            bin_idx = int(((angle_deg + 15.0) % 360.0) // 30.0)
            bin_counts[bin_idx] += 1
            bin_lengths[bin_idx] += length_m
            if ev.outcome == "Complete":
                bin_completed[bin_idx] += 1

    max_bin = max(bin_counts) if bin_counts else 1
    pass_sonar = [
        {
            "bin": i,
            "angle_deg": i * 30,
            "count": bin_counts[i],
            "norm_volume": round(bin_counts[i] / max(1, max_bin), 3),
            "avg_length_m": round(bin_lengths[i] / bin_counts[i], 1) if bin_counts[i] > 0 else 0.0,
            "completion_pct": round(100.0 * bin_completed[i] / bin_counts[i], 1)
            if bin_counts[i] > 0
            else None,
        }
        for i in range(12)
    ]

    lanes_out = [
        {
            "lane": name,
            "count": lane_counts[name],
            "share_pct": round(100.0 * lane_counts[name] / max(1, located_events), 1),
        }
        for name, _, _ in LANE_BOUNDS
    ]
    thirds_out = [
        {
            "third": name,
            "count": count,
            "share_pct": round(100.0 * count / max(1, located_events), 1),
        }
        for name, count in thirds.items()
    ]

    return {
        "player_id": player.id,
        "player_name": player.full_name,
        "season_year": season_year,
        "total_events": len(events),
        "passes_analyzed": pass_total,
        "zone_14_actions": zone_14,
        "zone_14_share_pct": round(100.0 * zone_14 / max(1, located_events), 1),
        "pass_sonar": pass_sonar,
        "lanes": lanes_out,
        "thirds": thirds_out,
    }


def compute_match_story(db: Session, *, match_id: int) -> dict[str, Any]:
    """
    Full Match Telemetry Sheet:
    - Cumulative xG Race timeline (Home vs Away minute-by-minute step data)
    - Dual-Team Shotmap (Home attacks right toward x=105, Away flipped to attack left toward x=0)
    - Top Match Performers from both sides
    """
    match = db.get(Match, match_id)
    if match is None:
        raise ValueError(f"Match {match_id} not found.")

    shots = db.execute(
        select(Shot, Player.full_name)
        .join(Player, Shot.player_id == Player.id)
        .where(Shot.match_id == match_id)
        .order_by(Shot.minute, Shot.id)
    ).all()

    pms_rows = db.execute(
        select(PlayerMatchStat, Player.full_name)
        .join(Player, PlayerMatchStat.player_id == Player.id)
        .where(PlayerMatchStat.match_id == match_id)
        .order_by(desc(PlayerMatchStat.xg), desc(PlayerMatchStat.xa))
    ).all()

    home_name = match.home_team_name or "Home"
    away_name = match.away_team_name or "Away"

    # Build cumulative xG race timeline
    home_xg = 0.0
    away_xg = 0.0
    home_shots = 0
    away_shots = 0
    timeline: list[dict[str, Any]] = [
        {"minute": 0, "home_xg": 0.0, "away_xg": 0.0, "event": None}
    ]
    dual_shots: list[dict[str, Any]] = []

    for s, pname in shots:
        is_home = s.venue == "Home"
        if is_home:
            home_xg += s.xg
            home_shots += 1
            plot_x = s.norm_x
            plot_y = s.norm_y
        else:
            away_xg += s.xg
            away_shots += 1
            # Flip Away team to attack left goal (x=0) so both teams fit cleanly on one full pitch
            plot_x = round(PITCH_LENGTH_M - s.norm_x, 3)
            plot_y = round(PITCH_WIDTH_M - s.norm_y, 3)

        timeline.append(
            {
                "minute": s.minute or 0,
                "home_xg": round(home_xg, 3),
                "away_xg": round(away_xg, 3),
                "event": (
                    f"{s.minute}' GOAL {pname} ({'H' if is_home else 'A'}, {s.xg:.2f} xG)"
                    if s.outcome == "Goal"
                    else None
                ),
                "is_goal": s.outcome == "Goal",
                "team": "Home" if is_home else "Away",
            }
        )
        dual_shots.append(
            {
                "id": s.id,
                "player_id": s.player_id,
                "player_name": pname,
                "team": "Home" if is_home else "Away",
                "team_name": home_name if is_home else away_name,
                "minute": s.minute,
                "x": plot_x,
                "y": plot_y,
                "xg": round(s.xg, 4),
                "outcome": s.outcome,
                "shot_type": s.shot_type,
                "situation": s.situation,
            }
        )

    last_min = max((t["minute"] for t in timeline), default=90)
    if last_min < 90:
        timeline.append(
            {"minute": 90, "home_xg": round(home_xg, 3), "away_xg": round(away_xg, 3), "event": None}
        )

    # Top performers across both teams (ranked by attacking + progressive impact)
    performers: list[dict[str, Any]] = []
    for pms, pname in pms_rows:
        pm = pms.position_metrics or {}
        prog = int(pm.get("progressive_passes", 0)) + int(pm.get("progressive_carries", 0))
        def_act = int(pm.get("tackles_won", 0)) + int(pm.get("interceptions", 0))
        impact = round(
            (pms.goals or 0) * 2.5
            + (pms.assists or 0) * 1.8
            + (pms.xg or 0.0) * 2.2
            + (pms.xa or 0.0) * 2.2
            + prog * 0.14
            + def_act * 0.18,
            2,
        )
        performers.append(
            {
                "player_id": pms.player_id,
                "player_name": pname,
                "team_name": pms.team_name,
                "venue": pms.venue,
                "position": pms.canonical_position or pms.position_played,
                "minutes": pms.minutes,
                "goals": pms.goals or 0,
                "assists": pms.assists or 0,
                "xg": round(pms.xg or 0.0, 2),
                "xa": round(pms.xa or 0.0, 2),
                "progressive_actions": prog,
                "defensive_actions": def_act,
                "impact_score": impact,
            }
        )
    performers.sort(key=lambda x: x["impact_score"], reverse=True)

    return {
        "match_id": match.id,
        "match_date": match.match_date.isoformat() if match.match_date else None,
        "competition_code": match.competition_code,
        "home_team": home_name,
        "away_team": away_name,
        "home_goals": match.home_goals,
        "away_goals": match.away_goals,
        "home_xg": round(home_xg, 2),
        "away_xg": round(away_xg, 2),
        "home_shots": home_shots,
        "away_shots": away_shots,
        "xg_race": timeline,
        "shots": dual_shots,
        "top_performers": performers[:10],
    }


# Tactical Formation Coordinates (vertical pitch: x in [0..100] left-to-right, y in [0..100] top-attack -> bottom-GK)
FORMATIONS: dict[str, list[tuple[str, str, float, float]]] = {
    "4-3-3": [
        ("GK", "GK", 50, 90),
        ("FB", "LB", 16, 72),
        ("CB", "LCB", 38, 75),
        ("CB", "RCB", 62, 75),
        ("FB", "RB", 84, 72),
        ("CDM", "CDM", 50, 56),
        ("CM", "LCM", 29, 46),
        ("CAM", "RCM/CAM", 71, 46),
        ("W", "LW", 18, 24),
        ("ST", "ST", 50, 16),
        ("W", "RW", 82, 24),
    ],
    "4-2-3-1": [
        ("GK", "GK", 50, 90),
        ("FB", "LB", 16, 73),
        ("CB", "LCB", 38, 76),
        ("CB", "RCB", 62, 76),
        ("FB", "RB", 84, 73),
        ("CDM", "LDM", 37, 57),
        ("CM", "RDM/CM", 63, 57),
        ("W", "LW", 17, 34),
        ("CAM", "CAM", 50, 36),
        ("W", "RW", 83, 34),
        ("ST", "ST", 50, 16),
    ],
    "3-4-2-1": [
        ("GK", "GK", 50, 90),
        ("CB", "LCB", 26, 75),
        ("CB", "CCB", 50, 77),
        ("CB", "RCB", 74, 75),
        ("FB", "LWB", 13, 53),
        ("CDM", "LCM/DM", 38, 55),
        ("CM", "RCM", 62, 55),
        ("FB", "RWB", 87, 53),
        ("CAM", "LAM", 34, 32),
        ("W", "RAM/W", 66, 32),
        ("ST", "ST", 50, 16),
    ],
}


def compute_best_xi(
    db: Session,
    *,
    competition_code: str | None = None,
    formation: str = "4-3-3",
    min_minutes: int = 270,
) -> dict[str, Any]:
    """
    Select the statistically optimal Best XI for a competition (or across all synced leagues)
    ranked by composite positional peer percentile + playing-time reliability.
    """
    form_key = formation if formation in FORMATIONS else "4-3-3"
    slots = FORMATIONS[form_key]

    # Pre-fetch candidate pools per canonical position
    pools: dict[str, list[dict[str, Any]]] = {}
    needed_positions = sorted({pos for pos, _, _, _ in slots})
    for pos in needed_positions:
        mat = build_position_feature_matrix(
            db,
            position=pos,
            min_minutes=min_minutes,
            competition_code=competition_code,
        )
        # Fallback if tournament/knockout pool has fewer players at high minutes threshold
        if len(mat["players"]) < 3 and min_minutes > 150:
            mat = build_position_feature_matrix(
                db,
                position=pos,
                min_minutes=150,
                competition_code=competition_code,
            )
        if len(mat["players"]) < 2 and min_minutes > 45:
            mat = build_position_feature_matrix(
                db,
                position=pos,
                min_minutes=45,
                competition_code=competition_code,
            )
        ranked = sorted(
            mat["players"],
            key=lambda p: (
                p["composite_percentile"] * 0.8 + min(100.0, (p["minutes"] or 0) / 12.0) * 0.2
            ),
            reverse=True,
        )
        pools[pos] = ranked

    used_ids: set[int] = set()
    lineup: list[dict[str, Any]] = []

    for pos, slot_label, fx, fy in slots:
        chosen = next((p for p in pools.get(pos, []) if p["player_id"] not in used_ids), None)
        if chosen:
            used_ids.add(chosen["player_id"])
            lineup.append(
                {
                    "slot": slot_label,
                    "position": pos,
                    "x": fx,
                    "y": fy,
                    "player_id": chosen["player_id"],
                    "player_name": chosen["player_name"],
                    "team_name": chosen["team_name"],
                    "competition_code": chosen["competition_code"],
                    "competition_name": chosen["competition_name"],
                    "season_label": chosen["season_label"],
                    "minutes": chosen["minutes"],
                    "goals": chosen["goals"],
                    "assists": chosen["assists"],
                    "xg": chosen["xg"],
                    "xa": chosen["xa"],
                    "composite_percentile": chosen["composite_percentile"],
                    "archetype": chosen["archetype"],
                }
            )
        else:
            lineup.append(
                {
                    "slot": slot_label,
                    "position": pos,
                    "x": fx,
                    "y": fy,
                    "player_id": None,
                    "player_name": "Insufficient Data",
                    "team_name": None,
                    "competition_code": competition_code,
                    "competition_name": None,
                    "season_label": None,
                    "minutes": 0,
                    "goals": 0,
                    "assists": 0,
                    "xg": 0.0,
                    "xa": 0.0,
                    "composite_percentile": None,
                    "archetype": None,
                }
            )

    filled = [p for p in lineup if p["player_id"] is not None]
    avg_pct = (
        round(sum(p["composite_percentile"] for p in filled if p["composite_percentile"] is not None) / len(filled), 1)
        if filled
        else None
    )

    comp_name = "All Synced Competitions"
    if competition_code:
        comp_row = db.execute(
            select(Competition).where(Competition.code == competition_code)
        ).scalar_one_or_none()
        if comp_row:
            comp_name = comp_row.name

    return {
        "competition_code": competition_code or "ALL",
        "competition_name": comp_name,
        "formation": form_key,
        "available_formations": list(FORMATIONS.keys()),
        "min_minutes": min_minutes,
        "avg_composite_percentile": avg_pct,
        "total_goals": sum(p["goals"] or 0 for p in filled),
        "total_assists": sum(p["assists"] or 0 for p in filled),
        "total_xg": round(sum(p["xg"] or 0.0 for p in filled), 2),
        "total_xa": round(sum(p["xa"] or 0.0 for p in filled), 2),
        "lineup": lineup,
    }
