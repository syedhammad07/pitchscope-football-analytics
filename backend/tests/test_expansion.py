from datetime import datetime, timezone

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.analytics.context_adjusted import (
    compute_context_adjusted_profile,
    statsbomb_padj_multiplier,
)
from app.analytics.scouting import run_scouting_recommender
from app.analytics.scouting_ml import build_position_feature_matrix, find_similar_players
from app.analytics.tactical import (
    compute_best_xi,
    compute_match_story,
    compute_player_tactical_profile,
    compute_scatter_explorer,
)
from app.analytics.team_analysis import analyze_team, list_analyzable_teams
from app.core.database import Base
from app.models.entities import (
    Competition,
    Event,
    Match,
    Player,
    PlayerMatchStat,
    PlayerSeasonSummary,
    Season,
    Shot,
    Team,
)


@pytest.fixture()
def expansion_db():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    db = Session()

    comp = Competition(code="SB_9", name="1. Bundesliga", country="Germany", tier=1)
    db.add(comp)
    db.flush()
    season = Season(competition_id=comp.id, label="2023/2024", start_year=2023)
    db.add(season)
    db.flush()

    t1 = Team(name="Alpha United", normalized_name="alpha united")
    t2 = Team(name="Beta Athletic", normalized_name="beta athletic")
    db.add_all([t1, t2])
    db.flush()

    db.add(
        Match(
            season_id=season.id,
            match_date=datetime(2024, 3, 10, tzinfo=timezone.utc),
            home_team_id=t1.id,
            away_team_id=t2.id,
            home_team_name=t1.name,
            away_team_name=t2.name,
            home_goals=3,
            away_goals=1,
            source="statsbomb_open_data",
            external_match_id="m-exp-1",
        )
    )

    # Seed 14 Strikers with two clear playing-style profiles (poachers vs link-up creators)
    strikers: list[Player] = []
    for i in range(14):
        team = t1 if i < 2 else t2
        p = Player(
            full_name=f"Striker {i}",
            normalized_name=f"striker {i}",
            primary_position="ST",
            current_team_id=team.id,
        )
        db.add(p)
        db.flush()
        strikers.append(p)
        is_poacher = i % 2 == 0
        boost = i // 2
        db.add(
            PlayerSeasonSummary(
                player_id=p.id,
                season_id=season.id,
                team_id=team.id,
                team_name=team.name,
                canonical_position="ST",
                matches=22,
                minutes=1800,
                goals=(12 + boost * 2) if is_poacher else (5 + boost),
                assists=(2 + boost // 2) if is_poacher else (7 + boost),
                shots=(65 + boost * 5) if is_poacher else (32 + boost * 3),
                key_passes=(10 + boost) if is_poacher else (38 + boost * 3),
                xg=(11.5 + boost * 1.5) if is_poacher else (5.5 + boost * 0.7),
                xa=(1.5 + boost * 0.3) if is_poacher else (6.5 + boost * 0.6),
                extra_metrics={
                    "touches_in_box": (210 + boost * 15) if is_poacher else (95 + boost * 8),
                    "aerial_duels_won": (38 + boost * 4) if is_poacher else (12 + boost * 2),
                    "pressures": (160 + boost * 10) if is_poacher else (410 + boost * 20),
                },
                source="statsbomb_open_data",
            )
        )

    # Seed a GK and a CB on Alpha United so team depth analysis detects thin/missing roles
    for role, name, extra in [
        ("GK", "Alpha Keeper", {"gk_saves": 65, "gk_save_pct": 76.0, "gk_goals_conceded": 20, "clean_sheet": 11}),
        ("CB", "Alpha CB", {"tackles_won": 38, "interceptions": 30, "clearances": 90, "blocks": 25, "pass_accuracy_pct": 87.0, "progressive_passes": 110}),
    ]:
        p = Player(full_name=name, normalized_name=name.lower(), primary_position=role, current_team_id=t1.id)
        db.add(p)
        db.flush()
        db.add(
            PlayerSeasonSummary(
                player_id=p.id,
                season_id=season.id,
                team_id=t1.id,
                team_name=t1.name,
                canonical_position=role,
                matches=22,
                minutes=1980,
                goals=0,
                assists=0,
                shots=1,
                key_passes=2,
                xg=0.1,
                xa=0.1,
                extra_metrics=extra,
                source="statsbomb_open_data",
            )
        )

    db.commit()
    yield db, t1, strikers
    db.close()
    engine.dispose()


def test_ml_clustering_and_cosine_similarity(expansion_db):
    db, _t1, strikers = expansion_db

    mat = build_position_feature_matrix(db, position="ST", min_minutes=270)
    assert mat["player_count"] == 14
    assert len(mat["clusters"]) >= 2
    assert mat["silhouette_score"] is not None
    assert mat["silhouette_score"] > 0.25  # Distinct poacher vs link-up profiles separate cleanly

    # Striker 0 (poacher) should have another even-indexed poacher as top cosine match
    sim = find_similar_players(db, player_id=strikers[0].id, limit=5)
    assert len(sim["similar_players"]) == 5
    top_match = sim["similar_players"][0]
    assert top_match["similarity_pct"] > 90.0
    assert int(top_match["player_name"].split()[-1]) % 2 == 0


def test_scouting_recommender_and_team_analysis(expansion_db):
    db, t1, _strikers = expansion_db

    rec = run_scouting_recommender(db, position="ST", preset="outperformers", min_minutes=270)
    assert rec["summary"]["total_evaluated"] == 14
    assert len(rec["recommendations"]) > 0
    assert rec["recommendations"][0]["suitability_score"] > 70.0

    teams = list_analyzable_teams(db)
    assert len(teams) == 2

    ta = analyze_team(db, team_id=t1.id, season_year=2023)
    assert ta["record"]["wins"] == 1
    assert ta["record"]["goals_for"] == 3
    assert len(ta["positional_depth"]) == 8
    assert len(ta["recruitment_gaps"]) >= 1


def test_pass_sonar_match_story_and_best_xi(expansion_db):
    db, _t1, strikers = expansion_db
    s0 = strikers[0]
    season = db.query(Season).first()
    match = db.query(Match).first()

    # Add genuine coordinate passes + shot + match appearances for Pass Sonar, xT, Network & Match Story
    s1 = strikers[1]
    for st_p in (s0, s1):
        db.add(
            PlayerMatchStat(
                player_id=st_p.id,
                match_id=match.id,
                season_id=season.id,
                team_name="Alpha United",
                opponent_name="Beta Athletic",
                venue="Home",
                canonical_position="ST",
                minutes=90,
                goals=1 if st_p.id == s0.id else 0,
                assists=0,
                shots=2,
                xg=0.42 if st_p.id == s0.id else 0.1,
                xa=0.42 if st_p.id == s0.id else 0.0,
                source="statsbomb_open_data",
            )
        )
    db.add(
        Event(
            player_id=s1.id,
            match_id=match.id,
            season_id=season.id,
            external_event_id="ev-s1-touch",
            event_type="BallRecovery",
            outcome="Complete",
            minute=23,
            norm_x=88.0,
            norm_y=36.0,
            source="statsbomb_open_data",
        )
    )
    db.add(
        Event(
            player_id=s0.id,
            match_id=match.id,
            season_id=season.id,
            external_event_id="ev-pass-1",
            event_type="Pass",
            outcome="Complete",
            minute=22,
            norm_x=76.0,
            norm_y=34.0,
            end_norm_x=92.0,
            end_norm_y=34.0,
            qualifiers={
                "progressive": True,
                "cross": False,
                "key_pass": True,
                "assist": True,
                "xa": 0.42,
                "recipient_name": s1.full_name,
            },
            source="statsbomb_open_data",
        )
    )
    db.add(
        Event(
            player_id=s0.id,
            match_id=match.id,
            season_id=season.id,
            external_event_id="ev-carry-1",
            event_type="ProgressiveCarry",
            outcome="Complete",
            minute=25,
            norm_x=65.0,
            norm_y=25.0,
            end_norm_x=84.0,
            end_norm_y=30.0,
            source="statsbomb_open_data",
        )
    )
    db.add(
        Shot(
            player_id=s0.id,
            match_id=match.id,
            season_id=season.id,
            season_year=2023,
            external_shot_id="sh-story-1",
            external_match_id=match.external_match_id,
            home_team="Alpha United",
            away_team="Beta Athletic",
            venue="Home",
            opponent="Beta Athletic",
            minute=30,
            half="1st Half",
            raw_x=0.9,
            raw_y=0.5,
            norm_x=94.5,
            norm_y=34.0,
            xg=0.42,
            raw_outcome="Goal",
            outcome="Goal",
            source="statsbomb_open_data",
        )
    )
    db.commit()

    tact = compute_player_tactical_profile(db, player_id=s0.id, season_year=2023)
    assert tact["passes_analyzed"] == 1
    assert tact["zone_14_actions"] == 1
    assert len(tact["pass_sonar"]) == 12
    assert tact["pass_sonar"][0]["count"] == 1  # 0 deg straight forward
    assert tact["expected_threat"]["xt_pass_added"] > 0
    assert tact["expected_threat"]["xt_carry_added"] > 0
    assert tact["expected_threat"]["xt_total_added"] > 0
    assert len(tact["expected_threat"]["grid"]) >= 1
    assert len(tact["chance_vectors"]) == 1
    assert tact["chance_vectors"][0]["is_assist"] is True

    story = compute_match_story(db, match_id=match.id)
    assert story["home_xg"] == pytest.approx(0.42)
    assert len(story["shots"]) == 1
    assert any(pt["is_goal"] for pt in story["xg_race"] if "is_goal" in pt)
    assert "passing_networks" in story
    assert len(story["passing_networks"]["home"]["nodes"]) == 2
    assert story["has_exact_pass_links"] is True
    assert len(story["passing_networks"]["home"]["edges"]) == 1

    xi = compute_best_xi(db, competition_code="SB_9", formation="4-3-3", min_minutes=270)
    assert len(xi["lineup"]) == 11
    assert xi["formation"] == "4-3-3"

    scatter = compute_scatter_explorer(
        db,
        position="ST",
        x_metric="xg_per_90",
        y_metric="xa_per_90",
        min_minutes=270,
    )
    assert scatter["player_count"] == 14
    assert scatter["median_x"] is not None
    assert scatter["median_y"] is not None


def test_padj_defensive_and_game_state_splits(expansion_db):
    db, _t1, strikers = expansion_db
    s0 = strikers[0]
    s1 = strikers[1]
    season = db.query(Season).first()
    match = db.query(Match).first()

    # Check StatsBomb sigmoid bounds and symmetry
    assert statsbomb_padj_multiplier(0.50) == pytest.approx(1.0)
    assert statsbomb_padj_multiplier(0.65) > 1.5
    assert statsbomb_padj_multiplier(0.35) < 0.5

    # Seed dominant home possession (700 passes vs 300 away passes -> 70% pass share -> PAdj > 1.7)
    db.add(
        PlayerMatchStat(
            player_id=s0.id,
            match_id=match.id,
            season_id=season.id,
            team_name="Alpha United",
            opponent_name="Beta Athletic",
            venue="Home",
            canonical_position="ST",
            minutes=90,
            goals=1,
            shots=2,
            xg=0.55,
            position_metrics={
                "passes_attempted": 700,
                "tackles": 2,
                "tackles_won": 2,
                "interceptions": 1,
                "pressures": 12,
                "clearances": 0,
                "ball_recoveries": 4,
            },
            source="statsbomb_open_data",
        )
    )
    db.add(
        PlayerMatchStat(
            player_id=s1.id,
            match_id=match.id,
            season_id=season.id,
            team_name="Beta Athletic",
            opponent_name="Alpha United",
            venue="Away",
            canonical_position="ST",
            minutes=90,
            position_metrics={"passes_attempted": 300},
            source="statsbomb_open_data",
        )
    )
    # Shot 1 at 20' scores 1-0 -> occurs in DRAWING state
    db.add(
        Shot(
            player_id=s0.id,
            match_id=match.id,
            season_id=season.id,
            season_year=2023,
            external_shot_id="sh-gs-1",
            external_match_id=match.external_match_id,
            home_team="Alpha United",
            away_team="Beta Athletic",
            venue="Home",
            opponent="Beta Athletic",
            minute=20,
            half="1st Half",
            raw_x=0.88,
            raw_y=0.5,
            norm_x=92.4,
            norm_y=34.0,
            xg=0.35,
            raw_outcome="Goal",
            outcome="Goal",
            source="statsbomb_open_data",
        )
    )
    # Shot 2 at 60' missed while 1-0 up -> occurs in LEADING state
    db.add(
        Shot(
            player_id=s0.id,
            match_id=match.id,
            season_id=season.id,
            season_year=2023,
            external_shot_id="sh-gs-2",
            external_match_id=match.external_match_id,
            home_team="Alpha United",
            away_team="Beta Athletic",
            venue="Home",
            opponent="Beta Athletic",
            minute=60,
            half="2nd Half",
            raw_x=0.84,
            raw_y=0.45,
            norm_x=88.2,
            norm_y=30.6,
            xg=0.20,
            raw_outcome="Off T",
            outcome="Missed",
            source="statsbomb_open_data",
        )
    )
    db.commit()

    ctx = compute_context_adjusted_profile(db, player_id=s0.id, season_year=2023)
    assert ctx["matches_analyzed"] == 1
    assert ctx["padj"]["avg_team_possession_pct"] == pytest.approx(70.0)
    ti_metric = ctx["padj"]["metrics"][0]
    assert ti_metric["key"] == "tackles_plus_interceptions"
    assert ti_metric["raw_per_90"] == pytest.approx(3.0)
    assert ti_metric["padj_per_90"] > ti_metric["raw_per_90"] * 1.6

    states = {r["state"]: r for r in ctx["game_states"]["states"]}
    assert states["Drawing"]["est_minutes"] == pytest.approx(20.0)
    assert states["Drawing"]["goals"] == 1
    assert states["Drawing"]["shots"] == 1
    assert states["Leading"]["est_minutes"] == pytest.approx(70.0)
    assert states["Leading"]["shots"] == 1
    assert states["Leading"]["goals"] == 0
    assert states["Trailing"]["est_minutes"] == pytest.approx(0.0)
