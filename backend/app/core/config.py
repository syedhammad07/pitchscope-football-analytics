from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_DATA_DIR = BACKEND_ROOT / "data"
DEFAULT_DB_PATH = DEFAULT_DATA_DIR / "football_analytics.db"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(BACKEND_ROOT / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Football Player Analytics Platform"
    app_version: str = "0.2.0"
    database_url: str = f"sqlite:///{DEFAULT_DB_PATH.as_posix()}"

    # Cache freshness TTLs (hours)
    cache_ttl_league_hours: int = 12
    cache_ttl_player_hours: int = 6
    cache_ttl_historical_hours: int = 720  # 30 days for completed historical seasons

    # Respectful rate limiting & HTTP settings
    understat_min_request_interval_sec: float = 1.2
    understat_timeout_sec: float = 25.0
    understat_max_retries: int = 3

    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]


settings = Settings()
