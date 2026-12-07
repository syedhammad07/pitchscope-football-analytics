from datetime import datetime
from typing import Any

from pydantic import BaseModel, Field


class ProvenanceMeta(BaseModel):
    source: str
    retrieved_at: datetime | None = None
    season: str | None = None
    competition: str | None = None
    definition: str | None = None
    unit: str | None = None


class LeagueInfo(BaseModel):
    code: str
    name: str
    country: str | None = None
    tier: int | None = None
    synced_seasons: list[int] = Field(default_factory=list)


class PlayerSearchResult(BaseModel):
    id: int
    full_name: str
    primary_position: str | None = None
    position_label: str | None = None
    secondary_positions: list[str] = Field(default_factory=list)
    current_team: str | None = None
    external_ids: dict[str, str] = Field(default_factory=dict)
    latest_season: int | None = None
    latest_competition_code: str | None = None
    latest_competition_name: str | None = None
    latest_goals: int | None = None
    latest_minutes: int | None = None


class PlayerSeasonOverview(BaseModel):
    season_year: int
    season_label: str
    competition_code: str
    competition_name: str
    team_name: str | None = None
    raw_position: str | None = None
    canonical_position: str | None = None
    matches: int | None = None
    minutes: int | None = None
    goals: int | None = None
    assists: int | None = None
    shots: int | None = None
    xg: float | None = None
    xa: float | None = None
    source: str
    retrieved_at: datetime | None = None


class PlayerProfileResponse(BaseModel):
    id: int
    full_name: str
    primary_position: str | None = None
    position_label: str | None = None
    raw_position: str | None = None
    secondary_positions: list[str] = Field(default_factory=list)
    current_team: str | None = None
    historical_clubs: list[str] = Field(default_factory=list)
    external_ids: dict[str, str] = Field(default_factory=dict)
    available_seasons: list[PlayerSeasonOverview] = Field(default_factory=list)
    last_synced_at: datetime | None = None
    has_shot_data: bool = False
    has_match_data: bool = False


class LeagueRankingSummary(BaseModel):
    ranking_type: str  # e.g. "Golden Boot Race" or "Chance Creation (xA) Rank"
    metric_key: str
    rank: int | None = None
    tied: bool = False
    total_ranked_players: int = 0
    leader_name: str | None = None
    leader_value: float | None = None
    player_value: float | None = None
    competition: str | None = None
    season: str | None = None
    note: str | None = None


class SeasonTotalsResponse(BaseModel):
    goals: int | None = None
    assists: int | None = None
    shots: int | None = None
    key_passes: int | None = None
    total_xg: float | None = None
    total_npxg: float | None = None
    total_xa: float | None = None
    xg_per_shot: float | None = None
    goals_minus_xg: float | None = None
    goals_per_90: float | None = None
    assists_per_90: float | None = None
    xg_per_90: float | None = None
    xa_per_90: float | None = None
    xg_chain: float | None = None
    xg_buildup: float | None = None
    minutes_played: int | None = None
    matches_played: int | None = None


class PlayerSeasonDashboardResponse(BaseModel):
    player_id: int
    player_name: str
    position_evaluated: str | None = None
    position_label: str | None = None
    team_name: str | None = None
    competition_code: str
    competition_name: str
    season_year: int
    season_label: str
    season_totals: SeasonTotalsResponse
    position_metrics: dict[str, Any] = Field(default_factory=dict)
    league_ranking: LeagueRankingSummary
    unavailable_metrics: list[str] = Field(default_factory=list)
    provenance: ProvenanceMeta
    validation: dict[str, Any] | None = None


class ShotItem(BaseModel):
    id: int
    external_shot_id: str
    match_id: int | None = None
    external_match_id: str | None = None
    match_date: datetime | None = None
    home_team: str | None = None
    away_team: str | None = None
    venue: str | None = None
    opponent: str | None = None
    minute: int | None = None
    half: str | None = None
    raw_x: float
    raw_y: float
    norm_x: float
    norm_y: float
    xg: float
    raw_outcome: str
    outcome: str
    shot_type: str | None = None
    situation: str | None = None
    assisted_by: str | None = None
    last_action: str | None = None
    source: str


class ShotmapResponse(BaseModel):
    player_id: int
    player_name: str
    season_year: int
    season_label: str
    total_shots: int
    goals: int
    total_xg: float
    xg_per_shot: float | None = None
    filters_applied: dict[str, Any] = Field(default_factory=dict)
    shots: list[ShotItem] = Field(default_factory=list)
    provenance: ProvenanceMeta


class MatchLogItem(BaseModel):
    match_id: int
    external_match_id: str
    match_date: datetime | None = None
    home_team: str | None = None
    away_team: str | None = None
    home_goals: int | None = None
    away_goals: int | None = None
    team_name: str | None = None
    opponent_name: str | None = None
    venue: str | None = None
    position_played: str | None = None
    canonical_position: str | None = None
    minutes: int | None = None
    goals: int | None = None
    assists: int | None = None
    shots: int | None = None
    key_passes: int | None = None
    xg: float | None = None
    xa: float | None = None
    xg_chain: float | None = None
    xg_buildup: float | None = None
    source: str
