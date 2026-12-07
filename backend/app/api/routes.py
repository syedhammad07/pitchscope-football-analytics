from datetime import datetime
from typing import Any, Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.ai.interpreter import generate_player_report
from app.analytics.comparison import compare_players
from app.analytics.context_adjusted import compute_context_adjusted_profile
from app.analytics.expectations import evaluate_player_expectations
from app.analytics.financial import evaluate_financial_performance
from app.analytics.form_peak import compute_form_and_peak
from app.analytics.kde import HeatmapMode, compute_shooting_heatmap
from app.analytics.scouting import run_scouting_recommender
from app.analytics.scouting_ml import build_position_feature_matrix, find_similar_players
from app.analytics.tactical import (
    compute_best_xi,
    compute_match_story,
    compute_player_tactical_profile,
    compute_scatter_explorer,
)
from app.analytics.team_analysis import analyze_team, list_analyzable_teams
from app.core.database import get_db
from app.models.entities import (
    Competition,
    DataFetchLog,
    Event,
    Match,
    Player,
    PlayerExternalId,
    PlayerMatchStat,
    PlayerSeasonSummary,
    Season,
    Shot,
    Team,
    WatchlistEntry,
)
from app.providers.base import CANONICAL_POSITIONS, ProviderError, normalize_name
from app.providers.statsbomb import StatsBombOpenDataProvider
from app.providers.understat import SUPPORTED_UNDERSTAT_LEAGUES
from app.schemas.api import (
    LeagueInfo,
    LeagueRankingSummary,
    MatchLogItem,
    PlayerProfileResponse,
    PlayerSearchResult,
    PlayerSeasonDashboardResponse,
    PlayerSeasonOverview,
    ProvenanceMeta,
    SeasonTotalsResponse,
    ShotItem,
    ShotmapResponse,
)
from app.services.ingestion import IngestionService, format_season_label
from app.validation.validator import compute_per90, compute_xg_per_shot

router = APIRouter(prefix="/api", tags=["football-analytics"])

# Explicitly communicates which target metrics Understat does not provide per position (Rule #10)
UNDERSTAT_UNAVAILABLE_BY_POSITION: dict[str, list[str]] = {
    "GK": [
        "clean_sheets",
        "goals_conceded",
        "saves",
        "save_percentage",
        "penalty_saves",
        "psxg",
        "goals_prevented",
        "distribution_accuracy",
        "sweeper_actions",
    ],
    "CB": [
        "defensive_duels",
        "aerial_duels",
        "tackles",
        "interceptions",
        "clearances",
        "blocks",
        "errors_leading_to_goal",
        "passing_accuracy",
        "progressive_passes",
        "progressive_carries",
    ],
    "FB": [
        "tackles",
        "interceptions",
        "defensive_duels",
        "crosses_completed",
        "progressive_passes",
        "progressive_carries",
        "recoveries",
    ],
    "CDM": [
        "tackles",
        "interceptions",
        "ball_recoveries",
        "defensive_duels",
        "passing_accuracy",
        "progressive_passes",
        "progressive_carries",
        "pressures",
    ],
    "CM": [
        "passing_accuracy",
        "progressive_passes",
        "progressive_carries",
        "ball_recoveries",
        "tackles",
        "interceptions",
    ],
    "CAM": [
        "successful_dribbles",
        "progressive_carries",
        "through_balls",
        "shot_creating_actions",
    ],
    "W": [
        "shots_on_target",
        "successful_dribbles",
        "take_on_success_rate",
        "progressive_carries",
        "crosses",
        "touches_in_box",
    ],
    "ST": [
        "shots_on_target",
        "touches_in_box",
        "aerial_duels",
        "pressing_contributions",
    ],
}


@router.get("/health")
def health_check(db: Session = Depends(get_db)) -> dict[str, Any]:
    players_count = db.execute(select(func.count(Player.id))).scalar_one()
    shots_count = db.execute(select(func.count(Shot.id))).scalar_one()
    events_count = db.execute(select(func.count(Event.id))).scalar_one()
    matches_count = db.execute(select(func.count(PlayerMatchStat.id))).scalar_one()
    return {
        "status": "ok",
        "database": "connected",
        "counts": {
            "players": players_count,
            "shots": shots_count,
            "events": events_count,
            "player_match_stats": matches_count,
        },
    }


@router.get("/statsbomb/competitions")
async def list_statsbomb_competitions() -> list[dict[str, Any]]:
    provider = StatsBombOpenDataProvider()
    try:
        return await provider.list_competitions()
    except ProviderError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.post("/statsbomb/competitions/{competition_id}/seasons/{season_id}/sync")
async def sync_statsbomb_competition(
    competition_id: int,
    season_id: int,
    max_matches: int | None = Query(None, ge=1, le=400),
    team_filter: str | None = Query(None, description="Optional team name filter (e.g. 'Bayer Leverkusen')"),
    force: bool = Query(False),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    service = IngestionService(db)
    try:
        return await service.sync_statsbomb_competition(
            competition_id,
            season_id,
            max_matches=max_matches,
            team_filter=team_filter,
            force=force,
        )
    except ProviderError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/leagues", response_model=list[LeagueInfo])
def list_leagues(db: Session = Depends(get_db)) -> list[LeagueInfo]:
    synced_rows = db.execute(
        select(Competition.code, Season.start_year)
        .join(Season, Season.competition_id == Competition.id)
        .order_by(desc(Season.start_year))
    ).all()
    synced_by_code: dict[str, list[int]] = {}
    for code, year in synced_rows:
        synced_by_code.setdefault(code, []).append(year)

    return [
        LeagueInfo(
            code=code,
            name=meta["name"],
            country=meta.get("country"),
            tier=meta.get("tier"),
            synced_seasons=sorted(set(synced_by_code.get(code, [])), reverse=True),
        )
        for code, meta in SUPPORTED_UNDERSTAT_LEAGUES.items()
    ]


@router.post("/leagues/{league_code}/seasons/{season_year}/sync")
async def sync_league_season(
    league_code: str,
    season_year: int,
    force: bool = Query(False, description="Bypass cache TTL and force fresh retrieval"),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    service = IngestionService(db)
    try:
        return await service.sync_understat_league(league_code, season_year, force=force)
    except ProviderError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/competitions")
def list_synced_competitions(db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    rows = db.execute(
        select(
            Competition.code,
            Competition.name,
            Competition.country,
            Season.start_year,
            Season.label,
            func.count(PlayerSeasonSummary.id).label("player_records"),
        )
        .join(Season, Season.competition_id == Competition.id)
        .join(PlayerSeasonSummary, PlayerSeasonSummary.season_id == Season.id)
        .group_by(Competition.code, Competition.name, Competition.country, Season.start_year, Season.label)
        .order_by(desc(Season.start_year), Competition.name)
    ).all()
    # Group multi-season competitions into a single clean top-level entry (keeping all seasons accessible per player)
    grouped: dict[str, dict[str, Any]] = {}
    for code, name, country, s_year, s_label, cnt in rows:
        if code not in grouped:
            grouped[code] = {
                "code": code,
                "name": name,
                "country": country,
                "season_year": s_year,
                "season_label": s_label,
                "seasons": [s_label],
                "player_records": int(cnt),
            }
        else:
            grouped[code]["player_records"] += int(cnt)
            if s_label not in grouped[code]["seasons"]:
                grouped[code]["seasons"].append(s_label)
    out: list[dict[str, Any]] = []
    for item in grouped.values():
        seasons = item.pop("seasons")
        if len(seasons) > 1:
            item["season_label"] = f"{seasons[-1]}–{seasons[0]} ({len(seasons)})"
        out.append(item)
    return out


@router.get("/players/search", response_model=list[PlayerSearchResult])
def search_players(
    q: str = Query("", description="Player name search query"),
    position: str | None = Query(None, description="Filter by canonical position (GK, CB, FB, CDM, CM, CAM, W, ST)"),
    league: str | None = Query(None, description="Filter by competition code (e.g. EPL)"),
    season_year: int | None = Query(None, description="Filter by season start year (e.g. 2025)"),
    limit: int = Query(25, ge=1, le=100),
    db: Session = Depends(get_db),
) -> list[PlayerSearchResult]:
    stmt = select(Player)
    norm_q = normalize_name(q)
    if norm_q:
        stmt = stmt.where(Player.normalized_name.contains(norm_q))
    if position:
        stmt = stmt.where(Player.primary_position == position.upper())
    if league or season_year is not None:
        stmt = (
            stmt.join(PlayerSeasonSummary, PlayerSeasonSummary.player_id == Player.id)
            .join(Season, PlayerSeasonSummary.season_id == Season.id)
            .join(Competition, Season.competition_id == Competition.id)
        )
        if league:
            stmt = stmt.where(Competition.code == league)
        if season_year is not None:
            stmt = stmt.where(Season.start_year == season_year)
        stmt = stmt.distinct()

    # Rank search results by minutes played (most active players first) when browsing or searching
    minutes_subq = (
        select(
            PlayerSeasonSummary.player_id,
            func.max(PlayerSeasonSummary.minutes).label("max_minutes"),
        )
        .group_by(PlayerSeasonSummary.player_id)
        .subquery()
    )
    stmt = stmt.outerjoin(minutes_subq, minutes_subq.c.player_id == Player.id)
    players = (
        db.execute(
            stmt.order_by(desc(func.coalesce(minutes_subq.c.max_minutes, 0)), Player.full_name).limit(limit)
        )
        .scalars()
        .all()
    )
    results: list[PlayerSearchResult] = []
    for p in players:
        ext_map = {e.source: e.external_id for e in p.external_ids}
        summary_stmt = (
            select(PlayerSeasonSummary, Season, Competition)
            .join(Season, PlayerSeasonSummary.season_id == Season.id)
            .join(Competition, Season.competition_id == Competition.id)
            .where(PlayerSeasonSummary.player_id == p.id)
        )
        if league:
            summary_stmt = summary_stmt.where(Competition.code == league)
        latest_summary = db.execute(
            summary_stmt.order_by(desc(PlayerSeasonSummary.minutes), desc(Season.start_year)).limit(1)
        ).first()
        results.append(
            PlayerSearchResult(
                id=p.id,
                full_name=p.full_name,
                primary_position=(latest_summary[0].canonical_position if latest_summary else None)
                or p.primary_position,
                position_label=CANONICAL_POSITIONS.get(
                    ((latest_summary[0].canonical_position if latest_summary else None) or p.primary_position or ""),
                    None,
                ),
                secondary_positions=p.secondary_positions or [],
                current_team=(latest_summary[0].team_name if latest_summary else None)
                or (p.current_team.name if p.current_team else None),
                external_ids=ext_map,
                latest_season=latest_summary[1].start_year if latest_summary else None,
                latest_competition_code=latest_summary[2].code if latest_summary else None,
                latest_competition_name=latest_summary[2].name if latest_summary else None,
                latest_goals=latest_summary[0].goals if latest_summary else None,
                latest_minutes=latest_summary[0].minutes if latest_summary else None,
            )
        )
    return results


@router.post("/players/{player_id}/sync")
async def sync_player(
    player_id: int,
    force: bool = Query(False, description="Bypass cache TTL and force fresh retrieval"),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    player = db.get(Player, player_id)
    if player is None:
        raise HTTPException(status_code=404, detail=f"Player {player_id} not found.")
    service = IngestionService(db)
    try:
        return await service.sync_understat_player(player_id=player_id, force=force)
    except ProviderError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/players/{player_id}", response_model=PlayerProfileResponse)
def get_player_profile(player_id: int, db: Session = Depends(get_db)) -> PlayerProfileResponse:
    player = db.get(Player, player_id)
    if player is None:
        raise HTTPException(status_code=404, detail=f"Player {player_id} not found.")

    rows = db.execute(
        select(PlayerSeasonSummary, Season, Competition)
        .join(Season, PlayerSeasonSummary.season_id == Season.id)
        .join(Competition, Season.competition_id == Competition.id)
        .where(PlayerSeasonSummary.player_id == player.id)
        .order_by(desc(Season.start_year))
    ).all()

    available_seasons: list[PlayerSeasonOverview] = []
    clubs: list[str] = []
    for pss, season, comp in rows:
        if pss.team_name and pss.team_name not in clubs:
            clubs.append(pss.team_name)
        available_seasons.append(
            PlayerSeasonOverview(
                season_year=season.start_year,
                season_label=season.label,
                competition_code=comp.code,
                competition_name=comp.name,
                team_name=pss.team_name,
                raw_position=pss.raw_position,
                canonical_position=pss.canonical_position,
                matches=pss.matches,
                minutes=pss.minutes,
                goals=pss.goals,
                assists=pss.assists,
                shots=pss.shots,
                xg=round(pss.xg, 4) if pss.xg is not None else None,
                xa=round(pss.xa, 4) if pss.xa is not None else None,
                source=pss.source,
                retrieved_at=pss.retrieved_at,
            )
        )

    ext_map = {e.source: e.external_id for e in player.external_ids}
    shot_count = db.execute(select(func.count(Shot.id)).where(Shot.player_id == player.id)).scalar_one()
    match_count = db.execute(
        select(func.count(PlayerMatchStat.id)).where(PlayerMatchStat.player_id == player.id)
    ).scalar_one()

    latest_sync = None
    if "understat" in ext_map:
        latest_log = db.execute(
            select(DataFetchLog)
            .where(
                DataFetchLog.source == "understat",
                DataFetchLog.entity_type == "player_full",
                DataFetchLog.entity_key == f"player:{ext_map['understat']}",
                DataFetchLog.status == "success",
            )
            .order_by(desc(DataFetchLog.fetched_at))
            .limit(1)
        ).scalar_one_or_none()
        if latest_log:
            latest_sync = latest_log.fetched_at

    return PlayerProfileResponse(
        id=player.id,
        full_name=player.full_name,
        primary_position=player.primary_position,
        position_label=CANONICAL_POSITIONS.get(player.primary_position or "", None),
        raw_position=player.raw_position,
        secondary_positions=player.secondary_positions or [],
        current_team=player.current_team.name if player.current_team else (clubs[0] if clubs else None),
        historical_clubs=clubs,
        external_ids=ext_map,
        available_seasons=available_seasons,
        last_synced_at=latest_sync,
        has_shot_data=shot_count > 0,
        has_match_data=match_count > 0,
    )


def _compute_league_ranking(
    db: Session,
    *,
    player_id: int,
    season_id: int,
    competition_code: str,
    competition_name: str,
    season_label: str,
    position: str | None,
    source: str,
) -> LeagueRankingSummary:
    if position == "GK" and source == "understat":
        return LeagueRankingSummary(
            ranking_type="Goalkeeper Positional Ranking",
            metric_key="clean_sheets_or_psxg",
            competition=competition_name,
            season=season_label,
            note=(
                "Understat does not provide goalkeeper saves, clean sheets, or PSxG. "
                "Use StatsBomb Open Data or FotMob (Phase 4) for goalkeeper rankings."
            ),
        )

    # StatsBomb Open Data supplies full all-position metrics in extra_metrics
    if source == "statsbomb_open_data" and position in {"GK", "CB", "FB", "CDM"}:
        all_rows = db.execute(
            select(PlayerSeasonSummary, Player.full_name)
            .join(Player, Player.id == PlayerSeasonSummary.player_id)
            .where(
                PlayerSeasonSummary.season_id == season_id,
                PlayerSeasonSummary.source == source,
            )
        ).all()

        if position == "GK":
            ranking_type = "Goalkeeper Shot-Stopping Rank (Saves)"
            metric_key = "gk_saves"
            cohort = [
                (pss.player_id, name, float((pss.extra_metrics or {}).get("gk_saves", 0)))
                for pss, name in all_rows
                if pss.canonical_position == "GK"
            ]
        elif position in {"CB", "CDM"}:
            ranking_type = "Defensive Actions Rank (Tackles + Interceptions)"
            metric_key = "tackles_plus_interceptions"
            cohort = [
                (
                    pss.player_id,
                    name,
                    float((pss.extra_metrics or {}).get("tackles", 0))
                    + float((pss.extra_metrics or {}).get("interceptions", 0)),
                )
                for pss, name in all_rows
                if pss.canonical_position in {"CB", "CDM", "FB"}
            ]
        else:  # FB
            ranking_type = "Full-Back Progression Rank (Progressive Passes + Carries)"
            metric_key = "progressive_actions"
            cohort = [
                (
                    pss.player_id,
                    name,
                    float((pss.extra_metrics or {}).get("progressive_passes", 0))
                    + float((pss.extra_metrics or {}).get("progressive_carries", 0)),
                )
                for pss, name in all_rows
                if pss.canonical_position == "FB"
            ]

        cohort.sort(key=lambda item: (-item[2], item[1]))
        if not cohort:
            return LeagueRankingSummary(
                ranking_type=ranking_type,
                metric_key=metric_key,
                competition=competition_name,
                season=season_label,
                note="No positional peer cohort synced for this season.",
            )
        leader_name, leader_val = cohort[0][1], round(cohort[0][2], 3)
        player_val = next((v for pid, _n, v in cohort if pid == player_id), None)
        if player_val is None:
            return LeagueRankingSummary(
                ranking_type=ranking_type,
                metric_key=metric_key,
                total_ranked_players=len(cohort),
                leader_name=leader_name,
                leader_value=leader_val,
                competition=competition_name,
                season=season_label,
            )
        higher = sum(1 for _pid, _n, v in cohort if v > player_val + 1e-9)
        equal = sum(1 for _pid, _n, v in cohort if abs(v - player_val) <= 1e-9)
        return LeagueRankingSummary(
            ranking_type=ranking_type,
            metric_key=metric_key,
            rank=higher + 1,
            tied=equal > 1,
            total_ranked_players=len(cohort),
            leader_name=leader_name,
            leader_value=leader_val,
            player_value=round(player_val, 3),
            competition=competition_name,
            season=season_label,
            note="Ranked against synced positional peers from StatsBomb Open Data.",
        )

    # Choose position-appropriate ranking metric from summary columns
    if position in {"CAM", "CM"}:
        ranking_type = "Chance Creation Race (xA)"
        metric_key = "xa"
        metric_col = PlayerSeasonSummary.xa
    elif position in {"CDM", "FB", "CB"}:
        ranking_type = "Build-Up Contribution Rank (xGBuildup)"
        metric_key = "xg_buildup"
        metric_col = PlayerSeasonSummary.xg_buildup
    else:
        ranking_type = "Golden Boot Race"
        metric_key = "goals"
        metric_col = PlayerSeasonSummary.goals

    if competition_code == "UNDERSTAT":
        return LeagueRankingSummary(
            ranking_type=ranking_type,
            metric_key=metric_key,
            competition="Unknown League (Sync League First)",
            season=season_label,
            note="Sync the full league roster for this season to compute exact league-wide rankings.",
        )

    rows = db.execute(
        select(
            PlayerSeasonSummary.player_id,
            Player.full_name,
            func.sum(metric_col).label("metric_total"),
        )
        .join(Player, Player.id == PlayerSeasonSummary.player_id)
        .where(
            PlayerSeasonSummary.season_id == season_id,
            PlayerSeasonSummary.source == source,
            metric_col.is_not(None),
        )
        .group_by(PlayerSeasonSummary.player_id, Player.full_name)
        .order_by(desc("metric_total"), Player.full_name)
    ).all()

    if not rows:
        return LeagueRankingSummary(
            ranking_type=ranking_type,
            metric_key=metric_key,
            competition=competition_name,
            season=season_label,
            note="No league cohort data available for this season.",
        )

    leader_name = rows[0][1]
    leader_val = round(float(rows[0][2]), 3)
    player_val = None
    for pid, _name, val in rows:
        if pid == player_id:
            player_val = float(val)
            break

    if player_val is None:
        return LeagueRankingSummary(
            ranking_type=ranking_type,
            metric_key=metric_key,
            total_ranked_players=len(rows),
            leader_name=leader_name,
            leader_value=leader_val,
            competition=competition_name,
            season=season_label,
            note="Player has no recorded value for this ranking metric in this league season.",
        )

    # Standard competition ranking (1, 1, 3...)
    higher_count = sum(1 for _pid, _n, val in rows if float(val) > player_val + 1e-9)
    equal_count = sum(1 for _pid, _n, val in rows if abs(float(val) - player_val) <= 1e-9)
    rank = higher_count + 1

    return LeagueRankingSummary(
        ranking_type=ranking_type,
        metric_key=metric_key,
        rank=rank,
        tied=equal_count > 1,
        total_ranked_players=len(rows),
        leader_name=leader_name,
        leader_value=leader_val,
        player_value=round(player_val, 3),
        competition=competition_name,
        season=season_label,
        note=(
            "Based on all players synced for this competition & season. "
            + (
                "Defensive duel/tackle rankings require FotMob/StatsBomb integration (Phase 4)."
                if position in {"CB", "FB", "CDM"}
                else ""
            )
        ).strip(),
    )


@router.get("/players/{player_id}/seasons/{season_year}/dashboard", response_model=PlayerSeasonDashboardResponse)
def get_player_season_dashboard(
    player_id: int,
    season_year: int,
    source: str | None = Query(None, description="Optional explicit provider source (understat | statsbomb_open_data)"),
    competition_code: str | None = Query(None, description="Optional competition code when a player has multiple competitions in one year"),
    position_override: str | None = Query(
        None, description="Optional manual position override (GK, CB, FB, CDM, CM, CAM, W, ST)"
    ),
    db: Session = Depends(get_db),
) -> PlayerSeasonDashboardResponse:
    player = db.get(Player, player_id)
    if player is None:
        raise HTTPException(status_code=404, detail=f"Player {player_id} not found.")

    stmt = (
        select(PlayerSeasonSummary, Season, Competition)
        .join(Season, PlayerSeasonSummary.season_id == Season.id)
        .join(Competition, Season.competition_id == Competition.id)
        .where(
            PlayerSeasonSummary.player_id == player.id,
            Season.start_year == season_year,
        )
    )
    if source:
        stmt = stmt.where(PlayerSeasonSummary.source == source)
    if competition_code:
        stmt = stmt.where(Competition.code == competition_code)

    rows = db.execute(stmt.order_by(desc(PlayerSeasonSummary.minutes))).all()
    if not rows:
        raise HTTPException(
            status_code=404,
            detail=f"No season summary found for player {player_id} in season {season_year}.",
        )

    # Keep a single coherent data source (never silently combine Understat & StatsBomb metrics)
    chosen_source = source or (
        "statsbomb_open_data"
        if any(r[0].source == "statsbomb_open_data" for r in rows)
        and not any(r[0].source == "understat" for r in rows)
        else rows[0][0].source
    )
    rows = [r for r in rows if r[0].source == chosen_source]

    # Prefer named competition row over fallback UNDERSTAT bucket if both exist
    named_rows = [r for r in rows if r[2].code != "UNDERSTAT"]
    selected_rows = named_rows or rows
    # If player played multiple distinct competitions in the same start year and no filter given, isolate the highest-minutes competition
    if not competition_code and len({r[2].code for r in selected_rows}) > 1:
        top_comp_code = selected_rows[0][2].code
        selected_rows = [r for r in selected_rows if r[2].code == top_comp_code]
    # Deduplicate mid-season combined comma row if individual club rows exist
    if len(selected_rows) > 1:
        non_combined = [r for r in selected_rows if not (r[0].team_name and "," in r[0].team_name)]
        if non_combined:
            selected_rows = non_combined

    first_pss, season, comp = selected_rows[0]

    def sum_opt(attr: str) -> int | None:
        vals = [getattr(r[0], attr) for r in selected_rows if getattr(r[0], attr) is not None]
        return int(sum(vals)) if vals else None

    def sum_opt_float(attr: str) -> float | None:
        vals = [getattr(r[0], attr) for r in selected_rows if getattr(r[0], attr) is not None]
        return round(float(sum(vals)), 4) if vals else None

    goals = sum_opt("goals")
    assists = sum_opt("assists")
    shots = sum_opt("shots")
    key_passes = sum_opt("key_passes")
    minutes = sum_opt("minutes")
    matches = sum_opt("matches")
    total_xg = sum_opt_float("xg")
    total_npxg = sum_opt_float("npxg")
    total_xa = sum_opt_float("xa")
    xg_chain = sum_opt_float("xg_chain")
    xg_buildup = sum_opt_float("xg_buildup")

    team_names = list(dict.fromkeys(r[0].team_name for r in selected_rows if r[0].team_name))
    team_label = ", ".join(team_names) if team_names else None

    evaluated_pos = (
        position_override.upper()
        if position_override and position_override.upper() in CANONICAL_POSITIONS
        else (first_pss.canonical_position or player.primary_position)
    )

    goals_minus_xg = (
        round(goals - total_xg, 4) if goals is not None and total_xg is not None else None
    )

    ranking = _compute_league_ranking(
        db,
        player_id=player.id,
        season_id=season.id,
        competition_code=comp.code,
        competition_name=comp.name,
        season_label=season.label,
        position=evaluated_pos,
        source=chosen_source,
    )

    # Fetch latest validation audit for this season if player_full sync was performed
    validation_summary = None
    ext_understat = next((e.external_id for e in player.external_ids if e.source == "understat"), None)
    if chosen_source == "understat" and ext_understat:
        latest_log = db.execute(
            select(DataFetchLog)
            .where(
                DataFetchLog.source == "understat",
                DataFetchLog.entity_type == "player_full",
                DataFetchLog.entity_key == f"player:{ext_understat}",
                DataFetchLog.status == "success",
            )
            .order_by(desc(DataFetchLog.fetched_at))
            .limit(1)
        ).scalar_one_or_none()
        if latest_log and isinstance(latest_log.validation_summary, dict):
            validation_summary = latest_log.validation_summary.get(str(season_year))

    unavailable = (
        UNDERSTAT_UNAVAILABLE_BY_POSITION.get(evaluated_pos or "", [])
        if chosen_source == "understat"
        else (
            ["psxg", "goals_prevented_psxg"]
            if evaluated_pos == "GK"
            else []
        )
    )

    return PlayerSeasonDashboardResponse(
        player_id=player.id,
        player_name=player.full_name,
        position_evaluated=evaluated_pos,
        position_label=CANONICAL_POSITIONS.get(evaluated_pos or "", None),
        team_name=team_label,
        competition_code=comp.code,
        competition_name=comp.name,
        season_year=season.start_year,
        season_label=season.label,
        season_totals=SeasonTotalsResponse(
            goals=goals,
            assists=assists,
            shots=shots,
            key_passes=key_passes,
            total_xg=total_xg,
            total_npxg=total_npxg,
            total_xa=total_xa,
            xg_per_shot=compute_xg_per_shot(total_xg, shots),
            goals_minus_xg=goals_minus_xg,
            goals_per_90=compute_per90(goals, minutes),
            assists_per_90=compute_per90(assists, minutes),
            xg_per_90=compute_per90(total_xg, minutes),
            xa_per_90=compute_per90(total_xa, minutes),
            xg_chain=xg_chain,
            xg_buildup=xg_buildup,
            minutes_played=minutes,
            matches_played=matches,
        ),
        position_metrics=dict(first_pss.extra_metrics or {}),
        league_ranking=ranking,
        unavailable_metrics=unavailable,
        provenance=ProvenanceMeta(
            source=chosen_source,
            retrieved_at=first_pss.retrieved_at,
            season=season.label,
            competition=comp.name,
            definition=(
                "Understat event-derived attacking & expected-goals season aggregates."
                if chosen_source == "understat"
                else "StatsBomb Open Data full event-stream season aggregates across all positions."
            ),
            unit="mixed (counts, xG, percentages, minutes, per-90)",
        ),
        validation=validation_summary,
    )


def _query_filtered_shots(
    db: Session,
    *,
    player_id: int,
    season_year: int,
    outcome: str | None = None,
    half: str | None = None,
    venue: str | None = None,
    match_id: int | None = None,
) -> list[Shot]:
    stmt = select(Shot).where(Shot.player_id == player_id, Shot.season_year == season_year)
    if outcome:
        stmt = stmt.where(Shot.outcome == outcome)
    if half:
        stmt = stmt.where(Shot.half == half)
    if venue:
        stmt = stmt.where(Shot.venue == venue)
    if match_id is not None:
        stmt = stmt.where(Shot.match_id == match_id)
    return list(db.execute(stmt.order_by(Shot.match_date, Shot.minute)).scalars().all())


@router.get("/players/{player_id}/seasons/{season_year}/shots", response_model=ShotmapResponse)
def get_player_shots(
    player_id: int,
    season_year: int,
    outcome: Literal["Goal", "Saved", "Missed", "Blocked", "Other"] | None = None,
    half: Literal["1st Half", "2nd Half"] | None = None,
    venue: Literal["Home", "Away"] | None = None,
    match_id: int | None = None,
    db: Session = Depends(get_db),
) -> ShotmapResponse:
    player = db.get(Player, player_id)
    if player is None:
        raise HTTPException(status_code=404, detail=f"Player {player_id} not found.")

    shots = _query_filtered_shots(
        db,
        player_id=player_id,
        season_year=season_year,
        outcome=outcome,
        half=half,
        venue=venue,
        match_id=match_id,
    )
    total_xg = round(sum(s.xg for s in shots), 4)
    goals = sum(1 for s in shots if s.outcome == "Goal")
    retrieved_at: datetime | None = max((s.retrieved_at for s in shots), default=None)

    return ShotmapResponse(
        player_id=player.id,
        player_name=player.full_name,
        season_year=season_year,
        season_label=format_season_label(season_year),
        total_shots=len(shots),
        goals=goals,
        total_xg=total_xg,
        xg_per_shot=compute_xg_per_shot(total_xg, len(shots)),
        filters_applied={
            "outcome": outcome,
            "half": half,
            "venue": venue,
            "match_id": match_id,
        },
        shots=[
            ShotItem(
                id=s.id,
                external_shot_id=s.external_shot_id,
                match_id=s.match_id,
                external_match_id=s.external_match_id,
                match_date=s.match_date,
                home_team=s.home_team,
                away_team=s.away_team,
                venue=s.venue,
                opponent=s.opponent,
                minute=s.minute,
                half=s.half,
                raw_x=s.raw_x,
                raw_y=s.raw_y,
                norm_x=s.norm_x,
                norm_y=s.norm_y,
                xg=round(s.xg, 4),
                raw_outcome=s.raw_outcome,
                outcome=s.outcome,
                shot_type=s.shot_type,
                situation=s.situation,
                assisted_by=s.assisted_by,
                last_action=s.last_action,
                source=s.source,
            )
            for s in shots
        ],
        provenance=ProvenanceMeta(
            source=shots[0].source if shots else "none",
            retrieved_at=retrieved_at,
            season=format_season_label(season_year),
            definition="Exact recorded shot coordinates normalized to 105m x 68m attacking left-to-right.",
            unit="meters (105x68) & xG probability",
        ),
    )


@router.get("/players/{player_id}/seasons/{season_year}/heatmap")
def get_player_shooting_heatmap(
    player_id: int,
    season_year: int,
    mode: HeatmapMode = Query("frequency", description="frequency | goals | xg"),
    half: Literal["1st Half", "2nd Half"] | None = None,
    venue: Literal["Home", "Away"] | None = None,
    match_id: int | None = None,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    player = db.get(Player, player_id)
    if player is None:
        raise HTTPException(status_code=404, detail=f"Player {player_id} not found.")

    shots = _query_filtered_shots(
        db,
        player_id=player_id,
        season_year=season_year,
        half=half,
        venue=venue,
        match_id=match_id,
    )
    shot_dicts = [
        {"norm_x": s.norm_x, "norm_y": s.norm_y, "xg": s.xg, "outcome": s.outcome} for s in shots
    ]
    result = compute_shooting_heatmap(shot_dicts, mode=mode)
    result.update(
        {
            "player_id": player.id,
            "player_name": player.full_name,
            "season_year": season_year,
            "season_label": format_season_label(season_year),
            "source": shots[0].source if shots else "none",
        }
    )
    return result


@router.get("/players/{player_id}/seasons/{season_year}/matches", response_model=list[MatchLogItem])
def get_player_matches(
    player_id: int,
    season_year: int,
    db: Session = Depends(get_db),
) -> list[MatchLogItem]:
    player = db.get(Player, player_id)
    if player is None:
        raise HTTPException(status_code=404, detail=f"Player {player_id} not found.")

    rows = db.execute(
        select(PlayerMatchStat, Match, Season)
        .join(Match, PlayerMatchStat.match_id == Match.id)
        .join(Season, PlayerMatchStat.season_id == Season.id)
        .where(
            PlayerMatchStat.player_id == player_id,
            Season.start_year == season_year,
        )
        .order_by(desc(PlayerMatchStat.match_date))
    ).all()

    return [
        MatchLogItem(
            match_id=match.id,
            external_match_id=match.external_match_id,
            match_date=pms.match_date or match.match_date,
            home_team=match.home_team_name,
            away_team=match.away_team_name,
            home_goals=match.home_goals,
            away_goals=match.away_goals,
            team_name=pms.team_name,
            opponent_name=pms.opponent_name,
            venue=pms.venue,
            position_played=pms.position_played,
            canonical_position=pms.canonical_position,
            minutes=pms.minutes,
            goals=pms.goals,
            assists=pms.assists,
            shots=pms.shots,
            key_passes=pms.key_passes,
            xg=round(pms.xg, 4) if pms.xg is not None else None,
            xa=round(pms.xa, 4) if pms.xa is not None else None,
            xg_chain=round(pms.xg_chain, 4) if pms.xg_chain is not None else None,
            xg_buildup=round(pms.xg_buildup, 4) if pms.xg_buildup is not None else None,
            source=pms.source,
        )
        for pms, match, _season in rows
    ]


@router.get("/players/{player_id}/seasons/{season_year}/events")
def get_player_events(
    player_id: int,
    season_year: int,
    event_type: str | None = Query(
        None,
        description="Pass | ProgressiveCarry | Dribble | Tackle | Interception | BallRecovery | Goalkeeper",
    ),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    player = db.get(Player, player_id)
    if player is None:
        raise HTTPException(status_code=404, detail=f"Player {player_id} not found.")

    stmt = (
        select(Event)
        .join(Season, Event.season_id == Season.id)
        .where(Event.player_id == player_id, Season.start_year == season_year)
    )
    if event_type:
        stmt = stmt.where(Event.event_type == event_type)
    events = db.execute(stmt.order_by(Event.match_id, Event.minute)).scalars().all()
    return {
        "player_id": player.id,
        "player_name": player.full_name,
        "season_year": season_year,
        "total_events": len(events),
        "source": events[0].source if events else None,
        "events": [
            {
                "id": e.id,
                "event_type": e.event_type,
                "outcome": e.outcome,
                "minute": e.minute,
                "norm_x": e.norm_x,
                "norm_y": e.norm_y,
                "end_norm_x": e.end_norm_x,
                "end_norm_y": e.end_norm_y,
                "qualifiers": e.qualifiers,
            }
            for e in events
        ],
    }


@router.get("/data-quality")
def get_data_quality_report(
    limit: int = Query(30, ge=1, le=200),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    logs = db.execute(
        select(DataFetchLog).order_by(desc(DataFetchLog.fetched_at)).limit(limit)
    ).scalars().all()
    failed_count = sum(1 for l in logs if l.status != "success")
    validation_failures = sum(1 for l in logs if l.validation_passed is False)

    return {
        "total_recent_fetches": len(logs),
        "failed_fetches": failed_count,
        "validation_failures": validation_failures,
        "provider_status": {
            "statsbomb_open_data": "active (live verified full-pitch coordinates & all-position stats)",
            "transfermarkt": "active (live transfer history & historical market-value curves)",
            "understat": "integrated (currently under site maintenance; auto-resumes when online)",
            "fotmob": "optional (requires signed browser session)",
        },
        "recent_logs": [
            {
                "id": l.id,
                "source": l.source,
                "entity_type": l.entity_type,
                "entity_key": l.entity_key,
                "status": l.status,
                "http_status": l.http_status,
                "records_ingested": l.records_ingested,
                "validation_passed": l.validation_passed,
                "error_message": l.error_message,
                "fetched_at": l.fetched_at.isoformat() if l.fetched_at else None,
                "expires_at": l.expires_at.isoformat() if l.expires_at else None,
            }
            for l in logs
        ],
    }


# --- Phase 5: Performance vs Expectations & Positional Percentiles ---


@router.get("/players/{player_id}/seasons/{season_year}/expectations")
def get_player_expectations(
    player_id: int,
    season_year: int,
    position_override: str | None = Query(None),
    source: str | None = Query(None),
    competition_code: str | None = Query(None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    try:
        return evaluate_player_expectations(
            db,
            player_id=player_id,
            season_year=season_year,
            position_override=position_override,
            source=source,
            competition_code=competition_code,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


# --- Phase 6: Transfermarkt Sync & Financial Evaluation ---


@router.post("/players/{player_id}/financial/sync")
async def sync_player_financials(
    player_id: int,
    force: bool = Query(False),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    service = IngestionService(db)
    try:
        return await service.sync_transfermarkt_player(player_id, force=force)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ProviderError as exc:
        raise HTTPException(status_code=502, detail=str(exc)) from exc


@router.get("/players/{player_id}/financial")
def get_player_financials(
    player_id: int,
    season_year: int | None = Query(None),
    position_override: str | None = Query(None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    try:
        return evaluate_financial_performance(
            db,
            player_id=player_id,
            season_year=season_year,
            position_override=position_override,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


# --- Phase 7: Current Form, Career Peak & Career Timeline ---


@router.get("/players/{player_id}/form-peak")
def get_player_form_and_peak(
    player_id: int,
    season_year: int | None = Query(None),
    window: int = Query(5, ge=3, le=20),
    position_override: str | None = Query(None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    try:
        return compute_form_and_peak(
            db,
            player_id=player_id,
            season_year=season_year,
            window=window,
            position_override=position_override,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


# --- Phase 8: Multi-Player Comparison Engine ---


@router.get("/compare")
def get_player_comparison(
    player_ids: str = Query(..., description="Comma-separated player IDs (2 to 4 players), e.g. '29,17,25'"),
    season_year: int | None = Query(None),
    position_override: str | None = Query(None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    try:
        parsed_ids = [int(x.strip()) for x in player_ids.split(",") if x.strip()]
    except ValueError as exc:
        raise HTTPException(status_code=400, detail="player_ids must be comma-separated integers.") from exc
    try:
        return compare_players(
            db,
            player_ids=parsed_ids,
            season_year=season_year,
            position_override=position_override,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# --- Phase 9: AI-Assisted 7-Section Player Evaluation Report ---


@router.post("/players/{player_id}/seasons/{season_year}/report")
async def create_player_report(
    player_id: int,
    season_year: int,
    position_override: str | None = Query(None),
    use_llm: bool = Query(True),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    try:
        return await generate_player_report(
            db,
            player_id=player_id,
            season_year=season_year,
            position_override=position_override,
            use_llm=use_llm,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


# --- Expansion Pillars A, B, C & D: Scouting, Transfer Recommender, ML Similarity & Team Analysis ---


@router.get("/scouting/recommend")
def scouting_recommendations(
    position: str = Query("ALL", description="ALL | GK | CB | FB | CDM | CM | CAM | W | ST"),
    competition_code: str | None = Query(None),
    archetype: str | None = Query(None),
    preset: Literal["all", "outperformers", "underrated", "value"] = Query("all"),
    min_minutes: int = Query(270, ge=0, le=3500),
    min_percentile: float = Query(0.0, ge=0.0, le=100.0),
    max_budget_eur: float | None = Query(None, ge=0.0),
    limit: int = Query(35, ge=1, le=100),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return run_scouting_recommender(
        db,
        position=position,
        competition_code=competition_code,
        archetype=archetype,
        preset=preset,
        min_minutes=min_minutes,
        min_percentile=min_percentile,
        max_budget_eur=max_budget_eur,
        limit=limit,
    )


@router.get("/scouting/clusters/{position}")
def scouting_position_clusters(
    position: str,
    min_minutes: int = Query(270, ge=0, le=3500),
    competition_code: str | None = Query(None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    try:
        mat = build_position_feature_matrix(
            db,
            position=position,
            min_minutes=min_minutes,
            competition_code=competition_code,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    # Strip internal z_vector before JSON serialization
    clean_players = [{k: v for k, v in p.items() if k != "z_vector"} for p in mat["players"]]
    return {
        "position": mat["position"],
        "position_label": mat["position_label"],
        "player_count": mat["player_count"],
        "min_minutes": mat["min_minutes"],
        "silhouette_score": mat["silhouette_score"],
        "validation_note": mat["validation_note"],
        "clusters": mat["clusters"],
        "players": clean_players,
    }


@router.get("/players/{player_id}/similar")
def get_similar_players(
    player_id: int,
    position_override: str | None = Query(None),
    min_minutes: int = Query(270, ge=90, le=3000),
    limit: int = Query(8, ge=1, le=20),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    try:
        return find_similar_players(
            db,
            player_id=player_id,
            position_override=position_override,
            min_minutes=min_minutes,
            limit=limit,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/teams")
def get_teams_list(db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    return list_analyzable_teams(db)


@router.get("/teams/{team_id}/analysis")
def get_team_analysis(
    team_id: int,
    season_year: int | None = Query(None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    try:
        return analyze_team(db, team_id=team_id, season_year=season_year)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


# --- Tactical Intelligence: Pass Sonar, Match xG Race Story, Best XI & Persistent Watchlist ---


@router.get("/players/{player_id}/seasons/{season_year}/tactical")
def get_player_tactical_profile(
    player_id: int,
    season_year: int,
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    try:
        return compute_player_tactical_profile(db, player_id=player_id, season_year=season_year)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/players/{player_id}/seasons/{season_year}/context")
def get_player_context_adjusted(
    player_id: int,
    season_year: int,
    competition_code: str | None = Query(None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    try:
        return compute_context_adjusted_profile(
            db,
            player_id=player_id,
            season_year=season_year,
            competition_code=competition_code,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/matches/{match_id}/story")
def get_match_story(match_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    try:
        return compute_match_story(db, match_id=match_id)
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@router.get("/best-xi")
def get_best_xi(
    competition_code: str | None = Query(None),
    formation: str = Query("4-3-3", description="4-3-3 | 4-2-3-1 | 3-4-2-1"),
    min_minutes: int = Query(270, ge=90, le=3000),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return compute_best_xi(
        db,
        competition_code=competition_code,
        formation=formation,
        min_minutes=min_minutes,
    )


@router.get("/analytics/scatter")
def get_scatter_explorer(
    position: str = Query("ALL", description="ALL | GK | CB | FB | CDM | CM | CAM | W | ST"),
    competition_code: str | None = Query(None),
    x_metric: str = Query("progressive_passes_per_90"),
    y_metric: str = Query("progressive_carries_per_90"),
    min_minutes: int = Query(270, ge=45, le=3000),
    limit: int = Query(320, ge=10, le=500),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    return compute_scatter_explorer(
        db,
        position=position,
        competition_code=competition_code,
        x_metric=x_metric,
        y_metric=y_metric,
        min_minutes=min_minutes,
        limit=limit,
    )


@router.get("/watchlist")
def list_watchlist(db: Session = Depends(get_db)) -> list[dict[str, Any]]:
    rows = db.execute(
        select(WatchlistEntry, Player)
        .join(Player, WatchlistEntry.player_id == Player.id)
        .order_by(desc(WatchlistEntry.updated_at))
    ).all()
    out: list[dict[str, Any]] = []
    for entry, p in rows:
        latest = db.execute(
            select(PlayerSeasonSummary, Season, Competition)
            .join(Season, PlayerSeasonSummary.season_id == Season.id)
            .join(Competition, Season.competition_id == Competition.id)
            .where(PlayerSeasonSummary.player_id == p.id)
            .order_by(desc(PlayerSeasonSummary.minutes))
            .limit(1)
        ).first()
        out.append(
            {
                "id": entry.id,
                "player_id": p.id,
                "player_name": p.full_name,
                "position": (latest[0].canonical_position if latest else None) or p.primary_position,
                "team_name": latest[0].team_name if latest else None,
                "competition_code": entry.competition_code or (latest[2].code if latest else None),
                "competition_name": latest[2].name if latest else None,
                "minutes": latest[0].minutes if latest else None,
                "goals": latest[0].goals if latest else None,
                "tag": entry.tag,
                "note": entry.note,
                "updated_at": entry.updated_at.isoformat() if entry.updated_at else None,
            }
        )
    return out


@router.post("/watchlist")
def upsert_watchlist_entry(
    player_id: int = Query(...),
    tag: str = Query("Priority Target"),
    note: str | None = Query(None),
    competition_code: str | None = Query(None),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    player = db.get(Player, player_id)
    if player is None:
        raise HTTPException(status_code=404, detail=f"Player {player_id} not found.")
    entry = db.execute(
        select(WatchlistEntry).where(WatchlistEntry.player_id == player_id)
    ).scalar_one_or_none()
    if entry is None:
        entry = WatchlistEntry(player_id=player_id)
        db.add(entry)
    entry.tag = tag
    entry.note = note
    if competition_code:
        entry.competition_code = competition_code
    db.commit()
    return {
        "id": entry.id,
        "player_id": player.id,
        "player_name": player.full_name,
        "tag": entry.tag,
        "note": entry.note,
        "competition_code": entry.competition_code,
    }


@router.delete("/watchlist/{player_id}")
def remove_watchlist_entry(player_id: int, db: Session = Depends(get_db)) -> dict[str, Any]:
    entry = db.execute(
        select(WatchlistEntry).where(WatchlistEntry.player_id == player_id)
    ).scalar_one_or_none()
    if entry is None:
        raise HTTPException(status_code=404, detail="Player not in watchlist.")
    db.delete(entry)
    db.commit()
    return {"removed": True, "player_id": player_id}
