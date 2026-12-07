from datetime import datetime, timezone
import json
from typing import Any

from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.analytics.kde import compute_shooting_heatmap
from app.core.database import Base, get_db
from app.main import app
from app.models.entities import Player, Shot
from app.providers.base import (
    BaseDataProvider,
    ProviderLeaguePlayer,
    ProviderMatchStat,
    ProviderPlayerBundle,
    ProviderPlayerSeasonHistory,
    ProviderShot,
    normalize_position,
    normalize_shot_outcome,
    understat_to_metric_coords,
)
from app.providers.understat import extract_embedded_json
from app.services.ingestion import IngestionService
from app.validation.validator import compute_per90, compute_xg_per_shot, validate_player_season_data


@pytest.fixture()
def db_session():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
        future=True,
    )
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        engine.dispose()


def test_position_normalization_all_eight_roles():
    assert normalize_position("GK") == ("GK", [])
    assert normalize_position("DC") == ("CB", [])
    assert normalize_position("DR") == ("FB", [])
    assert normalize_position("DMC") == ("CDM", [])
    assert normalize_position("MC") == ("CM", [])
    assert normalize_position("AMC") == ("CAM", [])
    assert normalize_position("AMR FWL") == ("W", [])
    assert normalize_position("FW S") == ("ST", [])
    assert normalize_position("F M S") == ("ST", ["CM"])
    assert normalize_position("Sub") == (None, [])
    assert normalize_position(None) == (None, [])


def test_shot_outcome_and_coordinates():
    assert normalize_shot_outcome("Goal") == "Goal"
    assert normalize_shot_outcome("SavedShot") == "Saved"
    assert normalize_shot_outcome("MissedShots") == "Missed"
    assert normalize_shot_outcome("BlockedShot") == "Blocked"
    assert normalize_shot_outcome("ShotOnPost") == "Missed"

    x, y = understat_to_metric_coords(0.9, 0.5)
    assert x == pytest.approx(94.5)
    assert y == pytest.approx(34.0)


def test_extract_embedded_json():
    payload = [{"id": "10", "player_name": "Kylian Mbappé", "xG": "12.5"}]
    escaped = json.dumps(payload).encode("unicode_escape").decode("ascii").replace("'", "\\'")
    html = f"<script>var playersData = JSON.parse('{escaped}');</script>"
    parsed = extract_embedded_json(html, "playersData")
    assert parsed == payload


def test_validator_catches_integrity_errors():
    now = datetime.now(timezone.utc)
    shots = [
        ProviderShot(
            external_shot_id="s1",
            external_match_id="m1",
            season_year=2025,
            match_date=now,
            home_team="Team A",
            away_team="Team B",
            venue="Home",
            opponent="Team B",
            minute=23,
            half="1st Half",
            raw_x=0.90,
            raw_y=0.50,
            norm_x=94.5,
            norm_y=34.0,
            xg=0.45,
            raw_outcome="Goal",
            outcome="Goal",
            shot_type="RightFoot",
            situation="OpenPlay",
            assisted_by="Teammate",
            last_action="Pass",
            home_goals_at_match=2,
            away_goals_at_match=1,
            source="understat",
            retrieved_at=now,
        ),
        # Duplicate shot ID & out-of-bounds coordinate
        ProviderShot(
            external_shot_id="s1",
            external_match_id="m1",
            season_year=2025,
            match_date=now,
            home_team="Team A",
            away_team="Team B",
            venue="Home",
            opponent="Team B",
            minute=61,
            half="2nd Half",
            raw_x=1.25,
            raw_y=0.50,
            norm_x=131.25,
            norm_y=34.0,
            xg=0.20,
            raw_outcome="SavedShot",
            outcome="Saved",
            shot_type="LeftFoot",
            situation="OpenPlay",
            assisted_by=None,
            last_action="None",
            home_goals_at_match=2,
            away_goals_at_match=1,
            source="understat",
            retrieved_at=now,
        ),
    ]
    matches = [
        ProviderMatchStat(
            external_match_id="m1",
            season_year=2025,
            match_date=now,
            home_team="Team A",
            away_team="Team B",
            home_goals=2,
            away_goals=1,
            team_name="Team A",
            opponent_name="Team B",
            venue="Home",
            position_played="FW",
            minutes=180,  # Implausible minutes
            goals=1,
            assists=0,
            shots=2,
            key_passes=1,
            xg=0.65,
            npxg=0.65,
            npg=1,
            xa=0.1,
            xg_chain=0.8,
            xg_buildup=0.05,
            roster_id="r1",
            source="understat",
            retrieved_at=now,
        )
    ]

    report = validate_player_season_data(
        season_year=2025,
        shots=shots,
        matches=matches,
        summary_shots=5,
        summary_goals=1,
        summary_xg=0.65,
        summary_minutes=90,
    )
    assert report.passed is False
    failed_names = {c.name for c in report.checks if not c.passed}
    assert "no_duplicate_shots" in failed_names
    assert "shot_coordinates_in_bounds" in failed_names
    assert "shot_count_matches_summary" in failed_names
    assert "match_minutes_sane" in failed_names


def test_per90_and_xg_per_shot_never_fabricate_zero():
    assert compute_per90(None, 900) is None
    assert compute_per90(5, 0) is None
    assert compute_per90(5, 450) == pytest.approx(1.0)
    assert compute_xg_per_shot(0.0, 0) is None
    assert compute_xg_per_shot(3.0, 15) == pytest.approx(0.2)


class _StubProvider(BaseDataProvider):
    source_name = "understat"

    def __init__(self):
        self.league_calls = 0
        self.player_calls = 0

    async def fetch_league_players(
        self, league_code: str, season_year: int
    ) -> tuple[list[ProviderLeaguePlayer], int]:
        self.league_calls += 1
        now = datetime.now(timezone.utc)
        return [
            ProviderLeaguePlayer(
                external_player_id="1001",
                player_name="Sample Striker",
                team_name="Alpha FC",
                league_code=league_code,
                season_year=season_year,
                raw_position="F S",
                matches=2,
                minutes=180,
                goals=2,
                assists=1,
                shots=3,
                key_passes=2,
                xg=1.10,
                npxg=1.10,
                npg=2,
                xa=0.40,
                xg_chain=1.60,
                xg_buildup=0.20,
                yellow_cards=0,
                red_cards=0,
                source="understat",
                retrieved_at=now,
            ),
            ProviderLeaguePlayer(
                external_player_id="1002",
                player_name="Sample Keeper",
                team_name="Beta FC",
                league_code=league_code,
                season_year=season_year,
                raw_position="GK",
                matches=2,
                minutes=180,
                goals=0,
                assists=0,
                shots=0,
                key_passes=0,
                xg=0.0,
                npxg=0.0,
                npg=0,
                xa=0.0,
                xg_chain=0.1,
                xg_buildup=0.1,
                yellow_cards=0,
                red_cards=0,
                source="understat",
                retrieved_at=now,
            ),
        ], 200

    async def fetch_player_bundle(self, external_player_id: str) -> ProviderPlayerBundle:
        self.player_calls += 1
        now = datetime.now(timezone.utc)
        return ProviderPlayerBundle(
            external_player_id=external_player_id,
            player_name="Sample Striker",
            seasons=[
                ProviderPlayerSeasonHistory(
                    season_year=2025,
                    team_name="Alpha FC",
                    raw_position="FW",
                    matches=2,
                    minutes=180,
                    goals=2,
                    assists=1,
                    shots=3,
                    key_passes=2,
                    xg=1.10,
                    npxg=1.10,
                    npg=2,
                    xa=0.40,
                    xg_chain=1.60,
                    xg_buildup=0.20,
                    yellow_cards=0,
                    red_cards=0,
                    source="understat",
                    retrieved_at=now,
                )
            ],
            matches=[
                ProviderMatchStat(
                    external_match_id="m100",
                    season_year=2025,
                    match_date=now,
                    home_team="Alpha FC",
                    away_team="Beta FC",
                    home_goals=2,
                    away_goals=0,
                    team_name="Alpha FC",
                    opponent_name="Beta FC",
                    venue="Home",
                    position_played="FW",
                    minutes=90,
                    goals=1,
                    assists=1,
                    shots=2,
                    key_passes=1,
                    xg=0.70,
                    npxg=0.70,
                    npg=1,
                    xa=0.30,
                    xg_chain=1.0,
                    xg_buildup=0.1,
                    roster_id="r100",
                    source="understat",
                    retrieved_at=now,
                ),
                ProviderMatchStat(
                    external_match_id="m101",
                    season_year=2025,
                    match_date=now,
                    home_team="Gamma FC",
                    away_team="Alpha FC",
                    home_goals=1,
                    away_goals=1,
                    team_name="Alpha FC",
                    opponent_name="Gamma FC",
                    venue="Away",
                    position_played="FW",
                    minutes=90,
                    goals=1,
                    assists=0,
                    shots=1,
                    key_passes=1,
                    xg=0.40,
                    npxg=0.40,
                    npg=1,
                    xa=0.10,
                    xg_chain=0.6,
                    xg_buildup=0.1,
                    roster_id="r101",
                    source="understat",
                    retrieved_at=now,
                ),
            ],
            shots=[
                ProviderShot(
                    external_shot_id="sh1",
                    external_match_id="m100",
                    season_year=2025,
                    match_date=now,
                    home_team="Alpha FC",
                    away_team="Beta FC",
                    venue="Home",
                    opponent="Beta FC",
                    minute=15,
                    half="1st Half",
                    raw_x=0.92,
                    raw_y=0.48,
                    norm_x=96.6,
                    norm_y=35.36,
                    xg=0.55,
                    raw_outcome="Goal",
                    outcome="Goal",
                    shot_type="RightFoot",
                    situation="OpenPlay",
                    assisted_by="Midfielder",
                    last_action="Throughball",
                    home_goals_at_match=2,
                    away_goals_at_match=0,
                    source="understat",
                    retrieved_at=now,
                ),
                ProviderShot(
                    external_shot_id="sh2",
                    external_match_id="m100",
                    season_year=2025,
                    match_date=now,
                    home_team="Alpha FC",
                    away_team="Beta FC",
                    venue="Home",
                    opponent="Beta FC",
                    minute=52,
                    half="2nd Half",
                    raw_x=0.84,
                    raw_y=0.35,
                    norm_x=88.2,
                    norm_y=44.2,
                    xg=0.15,
                    raw_outcome="SavedShot",
                    outcome="Saved",
                    shot_type="LeftFoot",
                    situation="OpenPlay",
                    assisted_by="Winger",
                    last_action="Cross",
                    home_goals_at_match=2,
                    away_goals_at_match=0,
                    source="understat",
                    retrieved_at=now,
                ),
                ProviderShot(
                    external_shot_id="sh3",
                    external_match_id="m101",
                    season_year=2025,
                    match_date=now,
                    home_team="Gamma FC",
                    away_team="Alpha FC",
                    venue="Away",
                    opponent="Gamma FC",
                    minute=77,
                    half="2nd Half",
                    raw_x=0.89,
                    raw_y=0.52,
                    norm_x=93.45,
                    norm_y=32.64,
                    xg=0.40,
                    raw_outcome="Goal",
                    outcome="Goal",
                    shot_type="Head",
                    situation="FromCorner",
                    assisted_by="Winger",
                    last_action="Aerial",
                    home_goals_at_match=1,
                    away_goals_at_match=1,
                    source="understat",
                    retrieved_at=now,
                ),
            ],
        )


@pytest.mark.asyncio
async def test_ingestion_caching_validation_and_api(db_session):
    stub = _StubProvider()
    service = IngestionService(db_session, understat=stub)

    # 1. Sync league -> miss, then hit cache
    res1 = await service.sync_understat_league("EPL", 2025)
    assert res1["cached"] is False
    assert res1["records_ingested"] == 2
    res2 = await service.sync_understat_league("EPL", 2025)
    assert res2["cached"] is True
    assert stub.league_calls == 1

    # 2. Sync player -> validates shots/goals/xG/coords & caches
    striker = db_session.execute(
        select(Player).where(Player.full_name == "Sample Striker")
    ).scalar_one()
    p_res1 = await service.sync_understat_player(player_id=striker.id)
    assert p_res1["cached"] is False
    assert p_res1["validation_passed"] is True
    p_res2 = await service.sync_understat_player(player_id=striker.id)
    assert p_res2["cached"] is True
    assert stub.player_calls == 1

    # Force re-sync must NOT create duplicate shots
    await service.sync_understat_player(player_id=striker.id, force=True)
    shot_count = db_session.execute(select(func.count(Shot.id))).scalar_one()
    assert shot_count == 3

    # 3. Verify FastAPI endpoints with injected DB session
    def _override_db():
        yield db_session

    app.dependency_overrides[get_db] = _override_db
    try:
        client = TestClient(app)

        # Search
        r = client.get("/api/players/search", params={"q": "striker"})
        assert r.status_code == 200
        assert len(r.json()) == 1

        # Striker Dashboard -> Golden Boot Rank 1
        dash = client.get(f"/api/players/{striker.id}/seasons/2025/dashboard").json()
        assert dash["season_totals"]["goals"] == 2
        assert dash["season_totals"]["shots"] == 3
        assert dash["season_totals"]["goals_minus_xg"] == pytest.approx(0.9)
        assert dash["league_ranking"]["ranking_type"] == "Golden Boot Race"
        assert dash["league_ranking"]["rank"] == 1

        # Goalkeeper Dashboard -> NOT Golden Boot Race, discloses unavailable GK stats
        keeper = db_session.execute(
            select(Player).where(Player.full_name == "Sample Keeper")
        ).scalar_one()
        gk_dash = client.get(f"/api/players/{keeper.id}/seasons/2025/dashboard").json()
        assert gk_dash["league_ranking"]["ranking_type"] == "Goalkeeper Positional Ranking"
        assert gk_dash["league_ranking"]["rank"] is None
        assert "psxg" in gk_dash["unavailable_metrics"]

        # Shotmap filters
        goals_only = client.get(
            f"/api/players/{striker.id}/seasons/2025/shots",
            params={"outcome": "Goal", "venue": "Away"},
        ).json()
        assert goals_only["total_shots"] == 1
        assert goals_only["shots"][0]["external_shot_id"] == "sh3"

        # Shooting heatmap modes
        hm_xg = client.get(
            f"/api/players/{striker.id}/seasons/2025/heatmap",
            params={"mode": "xg"},
        ).json()
        assert hm_xg["heatmap_type"] == "shooting_heatmap"
        assert hm_xg["shot_count"] == 3
        assert len(hm_xg["cells"]) > 0
    finally:
        app.dependency_overrides.clear()


def test_shooting_heatmap_empty_case():
    res = compute_shooting_heatmap([], mode="goals")
    assert res["shot_count"] == 0
    assert res["cells"] == []
    assert res["heatmap_type"] == "shooting_heatmap"
