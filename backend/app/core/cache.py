from datetime import datetime, timedelta, timezone

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.entities import DataFetchLog


def is_cache_fresh(
    db: Session,
    *,
    source: str,
    entity_type: str,
    entity_key: str,
    force: bool = False,
) -> tuple[bool, DataFetchLog | None]:
    """Return (is_fresh, latest_success_log) for a given provider entity."""
    stmt = (
        select(DataFetchLog)
        .where(
            DataFetchLog.source == source,
            DataFetchLog.entity_type == entity_type,
            DataFetchLog.entity_key == entity_key,
            DataFetchLog.status == "success",
        )
        .order_by(desc(DataFetchLog.fetched_at))
        .limit(1)
    )
    latest = db.execute(stmt).scalar_one_or_none()
    if force or latest is None or latest.expires_at is None:
        return False, latest

    now = datetime.now(timezone.utc)
    expires = latest.expires_at
    if expires.tzinfo is None:
        expires = expires.replace(tzinfo=timezone.utc)
    return now < expires, latest


def compute_expiry(entity_type: str, is_historical: bool = False) -> datetime:
    now = datetime.now(timezone.utc)
    if is_historical:
        return now + timedelta(hours=settings.cache_ttl_historical_hours)
    if entity_type == "league_players":
        return now + timedelta(hours=settings.cache_ttl_league_hours)
    return now + timedelta(hours=settings.cache_ttl_player_hours)


def record_fetch_log(
    db: Session,
    *,
    source: str,
    entity_type: str,
    entity_key: str,
    status: str,
    http_status: int | None = None,
    records_ingested: int = 0,
    validation_passed: bool | None = None,
    validation_summary: dict | None = None,
    error_message: str | None = None,
    is_historical: bool = False,
) -> DataFetchLog:
    log = DataFetchLog(
        source=source,
        entity_type=entity_type,
        entity_key=entity_key,
        status=status,
        http_status=http_status,
        records_ingested=records_ingested,
        validation_passed=validation_passed,
        validation_summary=validation_summary or {},
        error_message=error_message,
        fetched_at=datetime.now(timezone.utc),
        expires_at=compute_expiry(entity_type, is_historical=is_historical)
        if status == "success"
        else None,
    )
    db.add(log)
    db.flush()
    return log
