from datetime import date, datetime, timedelta, timezone

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.ai.interpreter import generate_player_report
from app.analytics.comparison import compare_players
from app.analytics.expectations import evaluate_player_expectations, percentile_rank
from app.analytics.financial import evaluate_financial_performance
from app.analytics.form_peak import compute_form_and_peak
from app.core.database import Base
from app.models.entities import (
    Competition,
    MarketValue,
    Match,
    Player,
    PlayerMatchStat,
    PlayerSeasonSummary,
    Season,
    Transfer,
)
from app.providers.transfermarkt import parse_eur_amount


@pytest.fixture()
def seeded_db():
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

    # Seed 10 CAM peers + 1 GK so percentile cohorts are meaningful
    players: list[Player] = []
    for i in range(10):
        p = Player(
            full_name=f"CAM Player {i}",
            normalized_name=f"cam player {i}",
            primary_position="CAM",
            secondary_positions=[],
        )
        db.add(p)
        db.flush()
        players.append(p)
        db.add(
            PlayerSeasonSummary(
                player_id=p.id,
                season_id=season.id,
                team_name="Club FC",
                canonical_position="CAM",
                matches=20,
                minutes=1800,
                goals=2 + i,
                assists=1 + i,
                shots=20 + i * 4,
                key_passes=15 + i * 5,
                xg=2.0 + i * 0.6,
                xa=1.5 + i * 0.5,
                extra_metrics={
                    "progressive_passes": 40 + i * 15,
                    "progressive_carries": 30 + i * 12,
                    "passes_into_box": 15 + i * 7,
                    "dribbles_completed": 10 + i * 5,
                },
                source="statsbomb_open_data",
            )
        )

    # Seed 6 chronological matches for top CAM (players[9]) for rolling form/peak
    star = players[9]
    for m_idx in range(6):
        m = Match(
            season_id=season.id,
            match_date=datetime(2024, 1, 1, tzinfo=timezone.utc) + timedelta(days=m_idx * 7),
            home_team_name="Club FC",
            away_team_name=f"Opp {m_idx}",
            home_goals=2,
            away_goals=1,
            source="statsbomb_open_data",
            external_match_id=f"m-{m_idx}",
        )
        db.add(m)
        db.flush()
        db.add(
            PlayerMatchStat(
                player_id=star.id,
                match_id=m.id,
                season_id=season.id,
                team_name="Club FC",
                opponent_name=f"Opp {m_idx}",
                venue="Home" if m_idx % 2 == 0 else "Away",
                match_date=m.match_date,
                position_played="Center Attacking Midfield",
                canonical_position="CAM",
                minutes=90,
                goals=1 if m_idx >= 3 else 0,
                assists=1 if m_idx >= 4 else 0,
                shots=3,
                key_passes=3,
                xg=0.45 + m_idx * 0.05,
                xa=0.30,
                position_metrics={"progressive_passes": 8, "progressive_carries": 6, "dribbles_completed": 3},
                source="statsbomb_open_data",
            )
        )

    # Seed Transfermarkt transfer + valuation for star
    db.add(
        Transfer(
            player_id=star.id,
            from_club="Prev FC",
            to_club="Club FC",
            transfer_date=date(2023, 7, 1),
            fee_eur=30_000_000.0,
            fee_type="permanent_transfer",
            fee_reliability="reported",
            source="transfermarkt",
        )
    )
    db.add(
        MarketValue(
            player_id=star.id,
            observation_date=date(2024, 6, 1),
            value_eur=55_000_000.0,
            club_at_date="Club FC",
            source="transfermarkt",
        )
    )

    # Seed Goalkeeper with transfer fee to verify Cost/GA is NOT computed for GK
    gk = Player(full_name="Keeper One", normalized_name="keeper one", primary_position="GK", secondary_positions=[])
    db.add(gk)
    db.flush()
    db.add(
        PlayerSeasonSummary(
            player_id=gk.id,
            season_id=season.id,
            team_name="Club FC",
            canonical_position="GK",
            matches=20,
            minutes=1800,
            goals=0,
            assists=0,
            shots=0,
            key_passes=0,
            xg=0.0,
            xa=0.0,
            extra_metrics={
                "gk_saves": 70,
                "gk_save_pct": 78.0,
                "gk_goals_conceded": 18,
                "clean_sheet": 10,
                "pass_accuracy_pct": 82.0,
                "long_ball_accuracy_pct": 60.0,
                "gk_sweeper_actions": 8,
            },
            source="statsbomb_open_data",
        )
    )
    db.add(
        Transfer(
            player_id=gk.id,
            from_club="Old FC",
            to_club="Club FC",
            transfer_date=date(2023, 7, 1),
            fee_eur=15_000_000.0,
            fee_type="permanent_transfer",
            fee_reliability="reported",
            source="transfermarkt",
        )
    )
    db.commit()

    yield db, players, gk
    db.close()
    engine.dispose()


def test_parse_transfermarkt_fees():
    assert parse_eur_amount("€125.00M") == (125_000_000.0, "permanent_transfer", "reported")
    assert parse_eur_amount("€850k") == (850_000.0, "permanent_transfer", "reported")
    assert parse_eur_amount("free transfer") == (0.0, "free_transfer", "confirmed")
    assert parse_eur_amount("Loan fee: €2.50m") == (2_500_000.0, "loan_fee", "reported")
    assert parse_eur_amount("?") == (None, "undisclosed", "undisclosed")
    assert parse_eur_amount("-") == (None, "youth_or_internal", "not_applicable")


def test_percentile_rank_direction():
    assert percentile_rank(10.0, [1.0, 5.0, 10.0], higher_is_better=True) > 75.0
    assert percentile_rank(1.0, [1.0, 5.0, 10.0], higher_is_better=False) > 75.0


def test_expectations_financial_form_and_comparison(seeded_db):
    db, players, gk = seeded_db
    star = players[9]
    mid = players[4]

    # Phase 5: Expectations
    exp = evaluate_player_expectations(db, player_id=star.id, season_year=2023)
    assert exp["classification"] == "OVERPERFORMING"
    assert exp["composite_percentile"] >= 85.0
    assert len(exp["strengths"]) > 0

    # Phase 6: Financial (Attacking player gets cost/GA; GK explicitly omits cost/GA)
    fin_star = evaluate_financial_performance(db, player_id=star.id, season_year=2023)
    assert fin_star["has_financial_data"] is True
    assert fin_star["summary"]["market_value_change_vs_fee_eur"] == 25_000_000.0
    assert fin_star["summary"]["cost_per_goal_contribution_eur"] is not None

    fin_gk = evaluate_financial_performance(db, player_id=gk.id, season_year=2023)
    assert fin_gk["summary"]["cost_per_goal_contribution_eur"] is None

    # Phase 7: Form & Career Peak
    fp = compute_form_and_peak(db, player_id=star.id, season_year=2023, window=5)
    assert fp["form"]["actual_window"] == 5
    assert fp["career_peak"]["best_5_match_stretch"] is not None
    assert fp["career_peak"]["trajectory"]["stage"] == "Insufficient longitudinal history"

    # Phase 8: Multi-player comparison
    comp = compare_players(db, player_ids=[star.id, mid.id], season_year=2023)
    assert len(comp["players"]) == 2
    assert len(comp["radar_data"]) >= 6


@pytest.mark.asyncio
async def test_phase9_report_generation(seeded_db):
    db, players, _gk = seeded_db
    star = players[9]
    report = await generate_player_report(db, player_id=star.id, season_year=2023, use_llm=False)
    assert report["generator"] == "deterministic"
    assert len(report["sections"]["final_conclusion"]) == 9
    assert "# PLAYER PERFORMANCE REPORT" in report["markdown"]
