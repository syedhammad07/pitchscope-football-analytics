from typing import Any

from sqlalchemy import desc, func, or_, select
from sqlalchemy.orm import Session

from app.analytics.scouting import run_scouting_recommender
from app.analytics.scouting_ml import build_position_feature_matrix
from app.models.entities import (
    Competition,
    MarketValue,
    Match,
    Player,
    PlayerSeasonSummary,
    Season,
    Team,
)
from app.providers.base import CANONICAL_POSITIONS


def list_analyzable_teams(db: Session) -> list[dict[str, Any]]:
    """List synced clubs & national teams ranked by total synced player-minutes."""
    rows = db.execute(
        select(
            Team.id,
            Team.name,
            Competition.code,
            Competition.name,
            Season.start_year,
            Season.label,
            func.count(PlayerSeasonSummary.id).label("squad_size"),
            func.sum(PlayerSeasonSummary.minutes).label("total_minutes"),
            func.sum(PlayerSeasonSummary.goals).label("total_goals"),
            func.sum(PlayerSeasonSummary.xg).label("total_xg"),
        )
        .join(PlayerSeasonSummary, PlayerSeasonSummary.team_id == Team.id)
        .join(Season, PlayerSeasonSummary.season_id == Season.id)
        .join(Competition, Season.competition_id == Competition.id)
        .group_by(
            Team.id,
            Team.name,
            Competition.code,
            Competition.name,
            Season.start_year,
            Season.label,
        )
        .order_by(desc("total_minutes"), Team.name)
    ).all()

    return [
        {
            "team_id": r[0],
            "team_name": r[1],
            "competition_code": r[2],
            "competition_name": r[3],
            "season_year": r[4],
            "season_label": r[5],
            "squad_size": int(r[6]),
            "total_minutes": int(r[7] or 0),
            "total_goals": int(r[8] or 0),
            "total_xg": round(float(r[9] or 0.0), 2),
        }
        for r in rows
    ]


def analyze_team(
    db: Session,
    *,
    team_id: int,
    season_year: int | None = None,
) -> dict[str, Any]:
    """
    Section 23D — Team Analysis, Positional Depth Matrix & Automated Recruitment Gaps.
    """
    team = db.get(Team, team_id)
    if team is None:
        raise ValueError(f"Team {team_id} not found.")

    stmt = (
        select(PlayerSeasonSummary, Player, Season, Competition)
        .join(Player, PlayerSeasonSummary.player_id == Player.id)
        .join(Season, PlayerSeasonSummary.season_id == Season.id)
        .join(Competition, Season.competition_id == Competition.id)
        .where(PlayerSeasonSummary.team_id == team_id)
    )
    if season_year is not None:
        stmt = stmt.where(Season.start_year == season_year)

    rows = db.execute(stmt.order_by(desc(PlayerSeasonSummary.minutes))).all()
    if not rows:
        raise ValueError(f"No synced squad statistics found for {team.name}.")

    # Keep records from the team's highest-minutes competition season if multiple exist
    by_season: dict[int, int] = {}
    for pss, _p, season, _c in rows:
        by_season[season.id] = by_season.get(season.id, 0) + (pss.minutes or 0)
    target_season_id = max(by_season, key=by_season.get)
    squad_rows = [r for r in rows if r[2].id == target_season_id]

    season = squad_rows[0][2]
    comp = squad_rows[0][3]

    # Match-level results for this team in this season (W / D / L, Goals For, Goals Against)
    team_matches = db.execute(
        select(Match).where(
            Match.season_id == season.id,
            or_(Match.home_team_id == team.id, Match.away_team_id == team.id),
        )
    ).scalars().all()

    wins = draws = losses = gf = ga = 0
    for m in team_matches:
        if m.home_goals is None or m.away_goals is None:
            continue
        if m.home_team_id == team.id:
            scored, conceded = m.home_goals, m.away_goals
        else:
            scored, conceded = m.away_goals, m.home_goals
        gf += scored
        ga += conceded
        if scored > conceded:
            wins += 1
        elif scored == conceded:
            draws += 1
        else:
            losses += 1

    # Precompute positional matrices across all 8 roles for accurate squad composite percentiles & archetypes
    pos_lookup: dict[tuple[int, str], dict[str, Any]] = {}
    for pos_code in CANONICAL_POSITIONS:
        mat = build_position_feature_matrix(db, position=pos_code, min_minutes=90)
        for p_entry in mat["players"]:
            pos_lookup[(p_entry["player_id"], pos_code)] = p_entry

    # Synced market values
    mv_rows = db.execute(select(MarketValue).order_by(desc(MarketValue.observation_date))).scalars().all()
    latest_mv: dict[int, float] = {}
    for mv in mv_rows:
        if mv.player_id not in latest_mv:
            latest_mv[mv.player_id] = mv.value_eur

    # Aggregate attacking, progression & defensive team totals
    total_goals = sum(r[0].goals or 0 for r in squad_rows)
    total_assists = sum(r[0].assists or 0 for r in squad_rows)
    total_shots = sum(r[0].shots or 0 for r in squad_rows)
    total_xg = round(sum(r[0].xg or 0.0 for r in squad_rows), 2)
    total_xa = round(sum(r[0].xa or 0.0 for r in squad_rows), 2)
    total_prog_p = sum(int((r[0].extra_metrics or {}).get("progressive_passes", 0)) for r in squad_rows)
    total_prog_c = sum(int((r[0].extra_metrics or {}).get("progressive_carries", 0)) for r in squad_rows)
    total_tackles_w = sum(int((r[0].extra_metrics or {}).get("tackles_won", 0)) for r in squad_rows)
    total_ints = sum(int((r[0].extra_metrics or {}).get("interceptions", 0)) for r in squad_rows)
    total_pressures = sum(int((r[0].extra_metrics or {}).get("pressures", 0)) for r in squad_rows)
    pass_att = sum(int((r[0].extra_metrics or {}).get("passes_attempted", 0)) for r in squad_rows)
    pass_cmp = sum(int((r[0].extra_metrics or {}).get("passes_completed", 0)) for r in squad_rows)
    team_pass_acc = round(100.0 * pass_cmp / pass_att, 1) if pass_att > 0 else None

    # Build roster & 8-position depth breakdown
    roster: list[dict[str, Any]] = []
    by_pos: dict[str, list[dict[str, Any]]] = {p: [] for p in CANONICAL_POSITIONS}

    for pss, p, _s, _c in squad_rows:
        pos_code = pss.canonical_position or p.primary_position or "CM"
        ml_info = pos_lookup.get((p.id, pos_code), {})
        entry = {
            "player_id": p.id,
            "player_name": p.full_name,
            "position": pos_code,
            "matches": pss.matches,
            "minutes": pss.minutes or 0,
            "goals": pss.goals or 0,
            "assists": pss.assists or 0,
            "xg": round(pss.xg, 2) if pss.xg is not None else 0.0,
            "xa": round(pss.xa, 2) if pss.xa is not None else 0.0,
            "composite_percentile": ml_info.get("composite_percentile"),
            "archetype": ml_info.get("archetype"),
            "market_value_eur": latest_mv.get(p.id),
        }
        roster.append(entry)
        if pos_code in by_pos:
            by_pos[pos_code].append(entry)

    # Positional depth & recruitment gap evaluation
    depth_matrix: list[dict[str, Any]] = []
    recruitment_gaps: list[dict[str, Any]] = []

    for pos_code, pos_label in CANONICAL_POSITIONS.items():
        group = by_pos[pos_code]
        total_pos_mins = sum(x["minutes"] for x in group)
        regulars = [x for x in group if x["minutes"] >= 180]
        pcts = [x["composite_percentile"] for x in group if x["composite_percentile"] is not None]
        weights = [max(90, x["minutes"]) for x in group if x["composite_percentile"] is not None]
        weighted_pct = (
            round(sum(p * w for p, w in zip(pcts, weights)) / sum(weights), 1)
            if pcts
            else None
        )
        top_player = max(group, key=lambda x: x["minutes"]) if group else None

        if len(group) == 0:
            status = "Unfilled / Not Used"
        elif weighted_pct is not None and weighted_pct < 48.0:
            status = "Performance Gap"
        elif len(regulars) <= 1 and pos_code != "GK":
            status = "Thin Depth"
        elif weighted_pct is not None and weighted_pct >= 68.0:
            status = "Strong"
        else:
            status = "Adequate"

        row_obj = {
            "position": pos_code,
            "position_label": pos_label,
            "players_used": len(group),
            "regulars_180_plus": len(regulars),
            "total_minutes": total_pos_mins,
            "weighted_percentile": weighted_pct,
            "status": status,
            "lead_player": top_player["player_name"] if top_player else None,
            "lead_player_id": top_player["player_id"] if top_player else None,
        }
        depth_matrix.append(row_obj)

        if status in {"Performance Gap", "Thin Depth"}:
            recruitment_gaps.append(
                {
                    "position": pos_code,
                    "position_label": pos_label,
                    "reason": (
                        f"Weighted positional percentile is {weighted_pct}/100 across {len(group)} player(s)."
                        if status == "Performance Gap"
                        else f"Only {len(regulars)} regular player (>= 180') logged in {pos_label}; rotation depth is thin."
                    ),
                    "severity": "High" if status == "Performance Gap" else "Moderate",
                    "suggested_targets": [],
                }
            )

    # Auto-attach top 3 external recruitment targets for the top 2 recruitment gaps
    for gap in recruitment_gaps[:2]:
        rec = run_scouting_recommender(
            db,
            position=gap["position"],
            min_minutes=270,
            min_percentile=65.0,
            limit=10,
        )
        external = [
            r for r in rec["recommendations"] if r["team_name"] != team.name
        ][:3]
        gap["suggested_targets"] = [
            {
                "player_id": r["player_id"],
                "player_name": r["player_name"],
                "team_name": r["team_name"],
                "archetype": r["archetype"],
                "composite_percentile": r["composite_percentile"],
                "suitability_score": r["suitability_score"],
            }
            for r in external
        ]

    synced_mv_total = sum(x["market_value_eur"] for x in roster if x["market_value_eur"] is not None)
    synced_mv_players = sum(1 for x in roster if x["market_value_eur"] is not None)

    return {
        "team_id": team.id,
        "team_name": team.name,
        "competition_code": comp.code,
        "competition_name": comp.name,
        "season_year": season.start_year,
        "season_label": season.label,
        "record": {
            "matches_synced": len(team_matches),
            "wins": wins,
            "draws": draws,
            "losses": losses,
            "goals_for": gf,
            "goals_against": ga,
            "goal_difference": gf - ga,
        },
        "attacking_efficiency": {
            "goals_scored": total_goals,
            "assists": total_assists,
            "total_shots": total_shots,
            "total_xg": total_xg,
            "goals_minus_xg": round(total_goals - total_xg, 2),
            "xg_per_shot": round(total_xg / total_shots, 3) if total_shots > 0 else None,
            "total_xa": total_xa,
        },
        "progression_and_defense": {
            "pass_accuracy_pct": team_pass_acc,
            "progressive_passes": total_prog_p,
            "progressive_carries": total_prog_c,
            "tackles_won": total_tackles_w,
            "interceptions": total_ints,
            "pressures": total_pressures,
        },
        "market_value_coverage": {
            "synced_players": synced_mv_players,
            "squad_size": len(roster),
            "synced_total_eur": synced_mv_total if synced_mv_players > 0 else None,
            "note": (
                f"Market value summed across {synced_mv_players}/{len(roster)} players with synced Transfermarkt records."
            ),
        },
        "positional_depth": depth_matrix,
        "recruitment_gaps": recruitment_gaps,
        "squad_roster": roster,
    }
