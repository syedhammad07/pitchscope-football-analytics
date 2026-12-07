import math
from statistics import median
from typing import Any

from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.analytics.scouting_ml import build_position_feature_matrix
from app.models.entities import (
    Competition,
    Event,
    Match,
    Player,
    PlayerMatchStat,
    PlayerSeasonSummary,
    Season,
    Shot,
)
from app.providers.base import CANONICAL_POSITIONS, PITCH_LENGTH_M, PITCH_WIDTH_M

# Published Karun Singh 12x8 Expected Threat (xT) surface (8 rows width y=0..68, 12 cols length x=0..105 attacking L->R)
XT_GRID: list[list[float]] = [
    [0.00638303, 0.00779616, 0.00844854, 0.00977659, 0.01126267, 0.01248344, 0.01473596, 0.01745060, 0.02122129, 0.02756312, 0.03485072, 0.03792590],
    [0.00750072, 0.00878589, 0.00942382, 0.01059490, 0.01214719, 0.01384540, 0.01611813, 0.01870347, 0.02401521, 0.02953272, 0.04066992, 0.04647721],
    [0.00887990, 0.00977745, 0.01001304, 0.01110462, 0.01269174, 0.01429128, 0.01685596, 0.01935132, 0.02412240, 0.02855202, 0.05491138, 0.06442595],
    [0.00941056, 0.01082722, 0.01016549, 0.01132376, 0.01262646, 0.01484598, 0.01689528, 0.01997070, 0.02385149, 0.03511326, 0.10805102, 0.25745362],
    [0.00941056, 0.01082722, 0.01016549, 0.01132376, 0.01262646, 0.01484598, 0.01689528, 0.01997070, 0.02385149, 0.03511326, 0.10805102, 0.25745362],
    [0.00887990, 0.00977745, 0.01001304, 0.01110462, 0.01269174, 0.01429128, 0.01685596, 0.01935132, 0.02412240, 0.02855202, 0.05491138, 0.06442595],
    [0.00750072, 0.00878589, 0.00942382, 0.01059490, 0.01214719, 0.01384540, 0.01611813, 0.01870347, 0.02401521, 0.02953272, 0.04066992, 0.04647721],
    [0.00638303, 0.00779616, 0.00844854, 0.00977659, 0.01126267, 0.01248344, 0.01473596, 0.01745060, 0.02122129, 0.02756312, 0.03485072, 0.03792590],
]
XT_COLS = 12
XT_ROWS = 8


def _xt_cell(x: float, y: float) -> tuple[int, int]:
    col = max(0, min(XT_COLS - 1, int((x / PITCH_LENGTH_M) * XT_COLS)))
    row = max(0, min(XT_ROWS - 1, int((y / PITCH_WIDTH_M) * XT_ROWS)))
    return col, row


def _lookup_xt(x: float, y: float) -> float:
    col, row = _xt_cell(x, y)
    return XT_GRID[row][col]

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
            "passes_analyzed": 0,
            "pass_sonar": [],
            "lanes": [],
            "thirds": [],
            "zone_14_actions": 0,
            "zone_14_share_pct": 0.0,
            "expected_threat": {
                "model": "Karun Singh 12x8 Expected Threat (xT) Grid",
                "xt_total_added": 0.0,
                "xt_pass_added": 0.0,
                "xt_carry_added": 0.0,
                "xt_net": 0.0,
                "xt_per_90": None,
                "actions_evaluated": 0,
                "grid": [],
            },
            "chance_vectors": [],
        }

    # Fetch genuine season minutes for xT / 90 normalization
    season_minutes = db.execute(
        select(func.sum(PlayerSeasonSummary.minutes))
        .join(Season, PlayerSeasonSummary.season_id == Season.id)
        .where(
            PlayerSeasonSummary.player_id == player_id,
            Season.start_year == season_year,
        )
    ).scalar_one_or_none()
    season_minutes = int(season_minutes or 0)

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

    # 3. Deterministic Expected Threat (xT) 12x8 surface + Chance Creation / Assist Vectors
    xt_pass_added = 0.0
    xt_carry_added = 0.0
    xt_net = 0.0
    xt_actions_eval = 0
    xt_cell_sums: dict[tuple[int, int], float] = {}
    xt_cell_counts: dict[tuple[int, int], int] = {}
    chance_vectors: list[dict[str, Any]] = []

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

        # Expected Threat (xT) from genuine completed Passes & Progressive Carries
        if (
            ev.event_type in {"Pass", "ProgressiveCarry"}
            and ev.outcome == "Complete"
            and ev.norm_x is not None
            and ev.norm_y is not None
            and ev.end_norm_x is not None
            and ev.end_norm_y is not None
        ):
            sx, sy = float(ev.norm_x), float(ev.norm_y)
            ex, ey = float(ev.end_norm_x), float(ev.end_norm_y)
            delta_xt = _lookup_xt(ex, ey) - _lookup_xt(sx, sy)
            xt_actions_eval += 1
            xt_net += delta_xt
            if delta_xt > 0:
                if ev.event_type == "Pass":
                    xt_pass_added += delta_xt
                else:
                    xt_carry_added += delta_xt
                # Credit the origin zone where the progressive threat action was launched
                cell_key = _xt_cell(sx, sy)
                xt_cell_sums[cell_key] = xt_cell_sums.get(cell_key, 0.0) + delta_xt
                xt_cell_counts[cell_key] = xt_cell_counts.get(cell_key, 0) + 1

        if (
            ev.event_type == "Pass"
            and ev.norm_x is not None
            and ev.norm_y is not None
            and ev.end_norm_x is not None
            and ev.end_norm_y is not None
        ):
            q = ev.qualifiers or {}
            if q.get("key_pass") or q.get("assist"):
                chance_vectors.append(
                    {
                        "id": ev.id,
                        "minute": ev.minute,
                        "x": round(float(ev.norm_x), 2),
                        "y": round(float(ev.norm_y), 2),
                        "end_x": round(float(ev.end_norm_x), 2),
                        "end_y": round(float(ev.end_norm_y), 2),
                        "xa": round(float(q.get("xa") or 0.0), 4),
                        "is_assist": bool(q.get("assist")),
                        "is_cross": bool(q.get("cross")),
                        "recipient_name": q.get("recipient_name"),
                    }
                )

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

    xt_total_added = xt_pass_added + xt_carry_added
    max_cell_xt = max(xt_cell_sums.values(), default=0.0)
    cell_w = PITCH_LENGTH_M / XT_COLS
    cell_h = PITCH_WIDTH_M / XT_ROWS
    xt_grid_out = [
        {
            "col": col,
            "row": row,
            "x_start": round(col * cell_w, 2),
            "y_start": round(row * cell_h, 2),
            "width": round(cell_w, 2),
            "height": round(cell_h, 2),
            "xt_added": round(val, 4),
            "actions": xt_cell_counts.get((col, row), 0),
            "intensity": round(val / max_cell_xt, 3) if max_cell_xt > 0 else 0.0,
        }
        for (col, row), val in sorted(xt_cell_sums.items())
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
        "expected_threat": {
            "model": "Karun Singh 12x8 Expected Threat (xT) Grid",
            "xt_total_added": round(xt_total_added, 3),
            "xt_pass_added": round(xt_pass_added, 3),
            "xt_carry_added": round(xt_carry_added, 3),
            "xt_net": round(xt_net, 3),
            "xt_per_90": round((xt_total_added / season_minutes) * 90.0, 3)
            if season_minutes > 0
            else None,
            "actions_evaluated": xt_actions_eval,
            "grid": xt_grid_out,
        },
        "chance_vectors": chance_vectors,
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

    # Build genuine Team Average Positions & Passing Network per side from match Events + Shots
    match_events = db.execute(
        select(Event).where(Event.match_id == match_id)
    ).scalars().all()
    pms_by_pid = {pms.player_id: (pms, pname) for pms, pname in pms_rows}
    name_to_pid: dict[str, int] = {pname.lower(): pms.player_id for pms, pname in pms_rows}

    coords_by_pid: dict[int, list[tuple[float, float]]] = {}
    pass_count_by_pid: dict[int, int] = {}
    edge_counts: dict[tuple[str, int, int], int] = {}
    has_exact_links = False

    for ev in match_events:
        if ev.player_id not in pms_by_pid:
            continue
        pms_row, _ = pms_by_pid[ev.player_id]
        side = "Home" if pms_row.venue == "Home" else "Away"
        if ev.norm_x is not None and ev.norm_y is not None:
            coords_by_pid.setdefault(ev.player_id, []).append((float(ev.norm_x), float(ev.norm_y)))
        if ev.event_type == "Pass":
            pass_count_by_pid[ev.player_id] = pass_count_by_pid.get(ev.player_id, 0) + 1
            if ev.outcome == "Complete":
                q = ev.qualifiers or {}
                rec_name = q.get("recipient_name")
                if rec_name:
                    rec_pid = name_to_pid.get(str(rec_name).lower())
                    if rec_pid and rec_pid != ev.player_id and rec_pid in pms_by_pid:
                        rec_side = "Home" if pms_by_pid[rec_pid][0].venue == "Home" else "Away"
                        if rec_side == side:
                            has_exact_links = True
                            pair = (side, min(ev.player_id, rec_pid), max(ev.player_id, rec_pid))
                            edge_counts[pair] = edge_counts.get(pair, 0) + 1

    for s, _ in shots:
        if s.player_id in pms_by_pid:
            coords_by_pid.setdefault(s.player_id, []).append((float(s.norm_x), float(s.norm_y)))

    networks: dict[str, dict[str, Any]] = {}
    for side_key, team_label in [("Home", home_name), ("Away", away_name)]:
        side_nodes: list[dict[str, Any]] = []
        for pid, (pms_row, pname) in pms_by_pid.items():
            if (pms_row.venue or "Home") != side_key:
                continue
            pts = coords_by_pid.get(pid, [])
            if not pts:
                continue
            avg_x = round(sum(pt[0] for pt in pts) / len(pts), 2)
            avg_y = round(sum(pt[1] for pt in pts) / len(pts), 2)
            side_nodes.append(
                {
                    "player_id": pid,
                    "player_name": pname,
                    "position": pms_row.canonical_position or pms_row.position_played,
                    "minutes": pms_row.minutes or 0,
                    "avg_x": avg_x,
                    "avg_y": avg_y,
                    "actions": len(pts),
                    "passes": pass_count_by_pid.get(pid, 0),
                }
            )
        # Prioritize starters / highest-minute XI
        side_nodes.sort(key=lambda n: (n["minutes"], n["actions"]), reverse=True)
        top_nodes = side_nodes[:11]
        top_ids = {n["player_id"] for n in top_nodes}
        side_edges = [
            {
                "from_id": p1,
                "to_id": p2,
                "count": cnt,
            }
            for (s_key, p1, p2), cnt in edge_counts.items()
            if s_key == side_key and p1 in top_ids and p2 in top_ids
        ]
        side_edges.sort(key=lambda e: e["count"], reverse=True)
        networks[side_key.lower()] = {
            "team_name": team_label,
            "nodes": top_nodes,
            "edges": side_edges,
        }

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
        "has_exact_pass_links": has_exact_links,
        "passing_networks": networks,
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


SCATTER_METRICS: dict[str, dict[str, Any]] = {
    "xg_per_90": {"label": "xG / 90", "unit": "per 90"},
    "xa_per_90": {"label": "xA / 90", "unit": "per 90"},
    "goals_per_90": {"label": "Goals / 90", "unit": "per 90"},
    "goals_minus_xg": {"label": "Goals − xG", "unit": "total"},
    "progressive_passes_per_90": {"label": "Progressive Passes / 90", "unit": "per 90"},
    "progressive_carries_per_90": {"label": "Progressive Carries / 90", "unit": "per 90"},
    "defensive_actions_per_90": {"label": "Tackles + Interceptions / 90", "unit": "per 90"},
    "pass_accuracy_pct": {"label": "Pass Accuracy %", "unit": "%"},
    "composite_percentile": {"label": "Positional Peer Percentile", "unit": "pct"},
    "minutes": {"label": "Minutes Played", "unit": "min"},
    "market_value_eur": {"label": "Est. Market Value (€M)", "unit": "€M"},
}


def _extract_scatter_value(p: dict[str, Any], metric_key: str) -> float | None:
    mins = p.get("minutes") or 0
    per90 = 90.0 / mins if mins > 0 else 0.0
    raw = p.get("raw_metrics") or {}

    if metric_key == "xg_per_90":
        return round((p.get("xg") or 0.0) * per90, 3) if mins > 0 else None
    if metric_key == "xa_per_90":
        return round((p.get("xa") or 0.0) * per90, 3) if mins > 0 else None
    if metric_key == "goals_per_90":
        return round((p.get("goals") or 0) * per90, 3) if mins > 0 else None
    if metric_key == "goals_minus_xg":
        return round(float(p.get("goals") or 0) - float(p.get("xg") or 0.0), 3)
    if metric_key == "progressive_passes_per_90":
        val = raw.get("progressive_passes_per_90")
        return round(float(val), 3) if val is not None else None
    if metric_key == "progressive_carries_per_90":
        val = raw.get("progressive_carries_per_90")
        return round(float(val), 3) if val is not None else None
    if metric_key == "defensive_actions_per_90":
        t = raw.get("tackles_per_90") or raw.get("tackles_won_per_90") or 0.0
        i = raw.get("interceptions_per_90") or 0.0
        if "tackles_per_90" not in raw and "interceptions_per_90" not in raw and "tackles_won_per_90" not in raw:
            return None
        return round(float(t) + float(i), 3)
    if metric_key == "pass_accuracy_pct":
        val = raw.get("pass_accuracy_pct")
        return round(float(val), 2) if val is not None else None
    if metric_key == "composite_percentile":
        val = p.get("composite_percentile")
        return round(float(val), 1) if val is not None else None
    if metric_key == "minutes":
        return float(mins)
    if metric_key == "market_value_eur":
        mv = p.get("market_value_eur")
        return round(float(mv) / 1_000_000.0, 2) if mv is not None else None
    return None


def compute_scatter_explorer(
    db: Session,
    *,
    position: str = "ALL",
    competition_code: str | None = None,
    x_metric: str = "progressive_passes_per_90",
    y_metric: str = "progressive_carries_per_90",
    min_minutes: int = 270,
    limit: int = 320,
) -> dict[str, Any]:
    """
    2D Moneyball Scatter Explorer with exact cohort median crosshairs.
    Zero simulated data: players missing either metric are transparently excluded.
    """
    xm = x_metric if x_metric in SCATTER_METRICS else "xg_per_90"
    ym = y_metric if y_metric in SCATTER_METRICS else "xa_per_90"
    pos_upper = position.upper()
    positions = (
        [pos_upper]
        if pos_upper in CANONICAL_POSITIONS
        else list(CANONICAL_POSITIONS.keys())
    )

    points: list[dict[str, Any]] = []
    seen_ids: set[int] = set()
    for pos in positions:
        mat = build_position_feature_matrix(
            db,
            position=pos,
            min_minutes=min_minutes,
            competition_code=competition_code,
        )
        for p in mat["players"]:
            if p["player_id"] in seen_ids:
                continue
            xv = _extract_scatter_value(p, xm)
            yv = _extract_scatter_value(p, ym)
            if xv is None or yv is None:
                continue
            seen_ids.add(p["player_id"])
            points.append(
                {
                    "player_id": p["player_id"],
                    "player_name": p["player_name"],
                    "team_name": p["team_name"],
                    "position": pos,
                    "competition_code": p["competition_code"],
                    "competition_name": p["competition_name"],
                    "season_label": p["season_label"],
                    "minutes": p["minutes"],
                    "x": xv,
                    "y": yv,
                    "composite_percentile": p["composite_percentile"],
                    "archetype": p["archetype"],
                }
            )

    points.sort(key=lambda pt: (pt["composite_percentile"] or 0.0, pt["minutes"] or 0), reverse=True)
    points = points[:limit]

    xs = [pt["x"] for pt in points]
    ys = [pt["y"] for pt in points]

    return {
        "position": pos_upper,
        "competition_code": competition_code or "ALL",
        "min_minutes": min_minutes,
        "x_metric": {"key": xm, **SCATTER_METRICS[xm]},
        "y_metric": {"key": ym, **SCATTER_METRICS[ym]},
        "available_metrics": [{"key": k, **v} for k, v in SCATTER_METRICS.items()],
        "player_count": len(points),
        "median_x": round(float(median(xs)), 3) if xs else None,
        "median_y": round(float(median(ys)), 3) if ys else None,
        "points": points,
    }
