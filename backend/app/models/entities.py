from datetime import date, datetime, timezone
from typing import Any

from sqlalchemy import (
    JSON,
    Boolean,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Competition(Base):
    __tablename__ = "competitions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code: Mapped[str] = mapped_column(String(32), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(128))
    country: Mapped[str | None] = mapped_column(String(64), nullable=True)
    tier: Mapped[int | None] = mapped_column(Integer, nullable=True)

    seasons: Mapped[list["Season"]] = relationship(back_populates="competition")


class Season(Base):
    __tablename__ = "seasons"
    __table_args__ = (
        UniqueConstraint("competition_id", "start_year", name="uq_season_comp_year"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    competition_id: Mapped[int] = mapped_column(ForeignKey("competitions.id"), index=True)
    label: Mapped[str] = mapped_column(String(32))  # e.g., "2025/26"
    start_year: Mapped[int] = mapped_column(Integer, index=True)  # e.g., 2025
    start_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    end_date: Mapped[date | None] = mapped_column(Date, nullable=True)

    competition: Mapped["Competition"] = relationship(back_populates="seasons")


class Team(Base):
    __tablename__ = "teams"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(128), index=True)
    normalized_name: Mapped[str] = mapped_column(String(128), unique=True, index=True)
    country: Mapped[str | None] = mapped_column(String(64), nullable=True)
    external_ids: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)


class Player(Base):
    __tablename__ = "players"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    full_name: Mapped[str] = mapped_column(String(160), index=True)
    normalized_name: Mapped[str] = mapped_column(String(160), index=True)
    date_of_birth: Mapped[date | None] = mapped_column(Date, nullable=True)
    nationality: Mapped[str | None] = mapped_column(String(64), nullable=True)
    primary_position: Mapped[str | None] = mapped_column(String(16), nullable=True, index=True)
    raw_position: Mapped[str | None] = mapped_column(String(64), nullable=True)
    secondary_positions: Mapped[list[str]] = mapped_column(JSON, default=list)
    preferred_foot: Mapped[str | None] = mapped_column(String(16), nullable=True)
    current_team_id: Mapped[int | None] = mapped_column(ForeignKey("teams.id"), nullable=True)
    image_url: Mapped[str | None] = mapped_column(String(512), nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    current_team: Mapped["Team | None"] = relationship()
    external_ids: Mapped[list["PlayerExternalId"]] = relationship(
        back_populates="player", cascade="all, delete-orphan"
    )
    season_summaries: Mapped[list["PlayerSeasonSummary"]] = relationship(
        back_populates="player", cascade="all, delete-orphan"
    )


class PlayerExternalId(Base):
    __tablename__ = "player_external_ids"
    __table_args__ = (
        UniqueConstraint("source", "external_id", name="uq_player_ext_source_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    player_id: Mapped[int] = mapped_column(ForeignKey("players.id"), index=True)
    source: Mapped[str] = mapped_column(String(32), index=True)
    external_id: Mapped[str] = mapped_column(String(64), index=True)
    match_confidence: Mapped[float] = mapped_column(Float, default=1.0)
    verified: Mapped[bool] = mapped_column(Boolean, default=True)

    player: Mapped["Player"] = relationship(back_populates="external_ids")


class Match(Base):
    __tablename__ = "matches"
    __table_args__ = (
        UniqueConstraint("source", "external_match_id", name="uq_match_source_ext_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    season_id: Mapped[int | None] = mapped_column(ForeignKey("seasons.id"), nullable=True, index=True)
    match_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, index=True)
    home_team_id: Mapped[int | None] = mapped_column(ForeignKey("teams.id"), nullable=True)
    away_team_id: Mapped[int | None] = mapped_column(ForeignKey("teams.id"), nullable=True)
    home_team_name: Mapped[str | None] = mapped_column(String(128), nullable=True)
    away_team_name: Mapped[str | None] = mapped_column(String(128), nullable=True)
    home_goals: Mapped[int | None] = mapped_column(Integer, nullable=True)
    away_goals: Mapped[int | None] = mapped_column(Integer, nullable=True)
    competition_code: Mapped[str | None] = mapped_column(String(32), nullable=True, index=True)
    source: Mapped[str] = mapped_column(String(32), index=True)
    external_match_id: Mapped[str] = mapped_column(String(64), index=True)
    retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PlayerSeasonSummary(Base):
    """Canonical per-provider player season summary (preserves exact source figures without cross-mixing)."""

    __tablename__ = "player_season_summaries"
    __table_args__ = (
        UniqueConstraint(
            "player_id", "season_id", "team_id", "source", name="uq_player_season_team_source"
        ),
        Index("ix_pss_season_source", "season_id", "source"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    player_id: Mapped[int] = mapped_column(ForeignKey("players.id"), index=True)
    season_id: Mapped[int] = mapped_column(ForeignKey("seasons.id"), index=True)
    team_id: Mapped[int | None] = mapped_column(ForeignKey("teams.id"), nullable=True)
    team_name: Mapped[str | None] = mapped_column(String(128), nullable=True)
    raw_position: Mapped[str | None] = mapped_column(String(64), nullable=True)
    canonical_position: Mapped[str | None] = mapped_column(String(16), nullable=True, index=True)

    matches: Mapped[int | None] = mapped_column(Integer, nullable=True)
    minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    goals: Mapped[int | None] = mapped_column(Integer, nullable=True)
    assists: Mapped[int | None] = mapped_column(Integer, nullable=True)
    shots: Mapped[int | None] = mapped_column(Integer, nullable=True)
    key_passes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    xg: Mapped[float | None] = mapped_column(Float, nullable=True)
    npxg: Mapped[float | None] = mapped_column(Float, nullable=True)
    npg: Mapped[int | None] = mapped_column(Integer, nullable=True)
    xa: Mapped[float | None] = mapped_column(Float, nullable=True)
    xg_chain: Mapped[float | None] = mapped_column(Float, nullable=True)
    xg_buildup: Mapped[float | None] = mapped_column(Float, nullable=True)
    yellow_cards: Mapped[int | None] = mapped_column(Integer, nullable=True)
    red_cards: Mapped[int | None] = mapped_column(Integer, nullable=True)

    extra_metrics: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    source: Mapped[str] = mapped_column(String(32), index=True)
    retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    player: Mapped["Player"] = relationship(back_populates="season_summaries")
    season: Mapped["Season"] = relationship()
    team: Mapped["Team | None"] = relationship()


class PlayerMatchStat(Base):
    __tablename__ = "player_match_stats"
    __table_args__ = (
        UniqueConstraint("player_id", "match_id", "source", name="uq_pms_player_match_source"),
        Index("ix_pms_player_date", "player_id", "match_date"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    player_id: Mapped[int] = mapped_column(ForeignKey("players.id"), index=True)
    match_id: Mapped[int] = mapped_column(ForeignKey("matches.id"), index=True)
    season_id: Mapped[int | None] = mapped_column(ForeignKey("seasons.id"), nullable=True, index=True)
    team_id: Mapped[int | None] = mapped_column(ForeignKey("teams.id"), nullable=True)
    team_name: Mapped[str | None] = mapped_column(String(128), nullable=True)
    opponent_name: Mapped[str | None] = mapped_column(String(128), nullable=True)
    venue: Mapped[str | None] = mapped_column(String(8), nullable=True)  # "Home" | "Away"
    match_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    position_played: Mapped[str | None] = mapped_column(String(32), nullable=True)
    canonical_position: Mapped[str | None] = mapped_column(String(16), nullable=True)

    minutes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    goals: Mapped[int | None] = mapped_column(Integer, nullable=True)
    assists: Mapped[int | None] = mapped_column(Integer, nullable=True)
    shots: Mapped[int | None] = mapped_column(Integer, nullable=True)
    key_passes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    xg: Mapped[float | None] = mapped_column(Float, nullable=True)
    npxg: Mapped[float | None] = mapped_column(Float, nullable=True)
    npg: Mapped[int | None] = mapped_column(Integer, nullable=True)
    xa: Mapped[float | None] = mapped_column(Float, nullable=True)
    xg_chain: Mapped[float | None] = mapped_column(Float, nullable=True)
    xg_buildup: Mapped[float | None] = mapped_column(Float, nullable=True)
    roster_id: Mapped[str | None] = mapped_column(String(64), nullable=True)

    position_metrics: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    source: Mapped[str] = mapped_column(String(32), index=True)
    retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Shot(Base):
    __tablename__ = "shots"
    __table_args__ = (
        UniqueConstraint("source", "external_shot_id", name="uq_shot_source_ext_id"),
        Index("ix_shot_player_season", "player_id", "season_year"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    player_id: Mapped[int] = mapped_column(ForeignKey("players.id"), index=True)
    match_id: Mapped[int | None] = mapped_column(ForeignKey("matches.id"), nullable=True, index=True)
    season_id: Mapped[int | None] = mapped_column(ForeignKey("seasons.id"), nullable=True, index=True)
    season_year: Mapped[int | None] = mapped_column(Integer, nullable=True, index=True)
    external_shot_id: Mapped[str] = mapped_column(String(64), index=True)
    external_match_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)

    match_date: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    home_team: Mapped[str | None] = mapped_column(String(128), nullable=True)
    away_team: Mapped[str | None] = mapped_column(String(128), nullable=True)
    venue: Mapped[str | None] = mapped_column(String(8), nullable=True)  # "Home" | "Away"
    opponent: Mapped[str | None] = mapped_column(String(128), nullable=True)

    minute: Mapped[int | None] = mapped_column(Integer, nullable=True)
    half: Mapped[str | None] = mapped_column(String(16), nullable=True)  # "1st Half" | "2nd Half"

    # Preserve exact raw provider coordinates AND standardized 105m x 68m coordinates
    raw_x: Mapped[float] = mapped_column(Float)
    raw_y: Mapped[float] = mapped_column(Float)
    norm_x: Mapped[float] = mapped_column(Float)
    norm_y: Mapped[float] = mapped_column(Float)

    xg: Mapped[float] = mapped_column(Float)
    raw_outcome: Mapped[str] = mapped_column(String(32))
    outcome: Mapped[str] = mapped_column(String(32), index=True)  # Goal, Saved, Missed, Blocked, Other
    shot_type: Mapped[str | None] = mapped_column(String(32), nullable=True)
    situation: Mapped[str | None] = mapped_column(String(32), nullable=True)
    assisted_by: Mapped[str | None] = mapped_column(String(128), nullable=True)
    last_action: Mapped[str | None] = mapped_column(String(64), nullable=True)
    home_goals_at_match: Mapped[int | None] = mapped_column(Integer, nullable=True)
    away_goals_at_match: Mapped[int | None] = mapped_column(Integer, nullable=True)

    source: Mapped[str] = mapped_column(String(32), index=True)
    retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Event(Base):
    """Generic genuine-coordinate event stream table (for StatsBomb / event feeds in Phase 4+)."""

    __tablename__ = "events"
    __table_args__ = (
        UniqueConstraint("source", "external_event_id", name="uq_event_source_ext_id"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    player_id: Mapped[int] = mapped_column(ForeignKey("players.id"), index=True)
    match_id: Mapped[int | None] = mapped_column(ForeignKey("matches.id"), nullable=True, index=True)
    season_id: Mapped[int | None] = mapped_column(ForeignKey("seasons.id"), nullable=True, index=True)
    external_event_id: Mapped[str] = mapped_column(String(96), index=True)
    event_type: Mapped[str] = mapped_column(String(48), index=True)
    outcome: Mapped[str | None] = mapped_column(String(48), nullable=True)
    minute: Mapped[int | None] = mapped_column(Integer, nullable=True)
    raw_x: Mapped[float | None] = mapped_column(Float, nullable=True)
    raw_y: Mapped[float | None] = mapped_column(Float, nullable=True)
    norm_x: Mapped[float | None] = mapped_column(Float, nullable=True)
    norm_y: Mapped[float | None] = mapped_column(Float, nullable=True)
    end_norm_x: Mapped[float | None] = mapped_column(Float, nullable=True)
    end_norm_y: Mapped[float | None] = mapped_column(Float, nullable=True)
    qualifiers: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    source: Mapped[str] = mapped_column(String(32), index=True)
    retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class Transfer(Base):
    __tablename__ = "transfers"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    player_id: Mapped[int] = mapped_column(ForeignKey("players.id"), index=True)
    from_club: Mapped[str | None] = mapped_column(String(128), nullable=True)
    to_club: Mapped[str | None] = mapped_column(String(128), nullable=True)
    transfer_date: Mapped[date | None] = mapped_column(Date, nullable=True, index=True)
    age_at_transfer: Mapped[float | None] = mapped_column(Float, nullable=True)
    fee_eur: Mapped[float | None] = mapped_column(Float, nullable=True)
    fee_type: Mapped[str | None] = mapped_column(String(32), nullable=True)
    fee_reliability: Mapped[str] = mapped_column(String(32), default="reported")
    source: Mapped[str] = mapped_column(String(32), index=True)
    retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class MarketValue(Base):
    __tablename__ = "market_values"
    __table_args__ = (
        UniqueConstraint("player_id", "observation_date", "source", name="uq_mv_player_date_source"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    player_id: Mapped[int] = mapped_column(ForeignKey("players.id"), index=True)
    observation_date: Mapped[date] = mapped_column(Date, index=True)
    value_eur: Mapped[float] = mapped_column(Float)
    club_at_date: Mapped[str | None] = mapped_column(String(128), nullable=True)
    source: Mapped[str] = mapped_column(String(32), index=True)
    retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class PlayerSeasonMetric(Base):
    """Extensible key-value metric store with full source, unit, and definition provenance."""

    __tablename__ = "player_season_metrics"
    __table_args__ = (
        UniqueConstraint(
            "player_id", "season_id", "metric_key", "source", name="uq_psm_player_season_metric_source"
        ),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    player_id: Mapped[int] = mapped_column(ForeignKey("players.id"), index=True)
    season_id: Mapped[int] = mapped_column(ForeignKey("seasons.id"), index=True)
    team_id: Mapped[int | None] = mapped_column(ForeignKey("teams.id"), nullable=True)
    metric_key: Mapped[str] = mapped_column(String(64), index=True)
    metric_value: Mapped[float | None] = mapped_column(Float, nullable=True)
    unit: Mapped[str] = mapped_column(String(32), default="count")
    definition: Mapped[str | None] = mapped_column(Text, nullable=True)
    source: Mapped[str] = mapped_column(String(32), index=True)
    retrieved_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class DataFetchLog(Base):
    __tablename__ = "data_fetch_logs"
    __table_args__ = (
        Index("ix_fetch_lookup", "source", "entity_type", "entity_key", "fetched_at"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    source: Mapped[str] = mapped_column(String(32), index=True)
    entity_type: Mapped[str] = mapped_column(String(32), index=True)  # "league_players" | "player_full" | "match"
    entity_key: Mapped[str] = mapped_column(String(128), index=True)
    status: Mapped[str] = mapped_column(String(16), index=True)  # "success" | "failed" | "partial"
    http_status: Mapped[int | None] = mapped_column(Integer, nullable=True)
    records_ingested: Mapped[int] = mapped_column(Integer, default=0)
    validation_passed: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    validation_summary: Mapped[dict[str, Any]] = mapped_column(JSON, default=dict)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    fetched_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class PlayerReport(Base):
    __tablename__ = "player_reports"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    player_id: Mapped[int] = mapped_column(ForeignKey("players.id"), index=True)
    season_id: Mapped[int | None] = mapped_column(ForeignKey("seasons.id"), nullable=True, index=True)
    position_evaluated: Mapped[str] = mapped_column(String(16))
    fact_bundle_hash: Mapped[str] = mapped_column(String(64), index=True)
    generator: Mapped[str] = mapped_column(String(32))  # "deterministic" | "llm:<provider>"
    report_json: Mapped[dict[str, Any]] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class WatchlistEntry(Base):
    """Persistent scouting shortlist / watchlist entries with scout notes & tags."""

    __tablename__ = "watchlist_entries"
    __table_args__ = (UniqueConstraint("player_id", name="uq_watchlist_player"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    player_id: Mapped[int] = mapped_column(ForeignKey("players.id"), index=True)
    tag: Mapped[str] = mapped_column(String(32), default="Priority Target")
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    competition_code: Mapped[str | None] = mapped_column(String(32), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)
