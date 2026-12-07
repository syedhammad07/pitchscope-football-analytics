from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from datetime import datetime
import re
import unicodedata
from typing import Any

# Canonical 8-position taxonomy covering every role on a football pitch
CANONICAL_POSITIONS = {
    "GK": "Goalkeeper",
    "CB": "Centre-Back",
    "FB": "Full-Back / Wing-Back",
    "CDM": "Defensive Midfielder",
    "CM": "Central Midfielder",
    "CAM": "Attacking Midfielder",
    "W": "Winger",
    "ST": "Striker / Centre-Forward",
}

PITCH_LENGTH_M = 105.0
PITCH_WIDTH_M = 68.0


def normalize_name(name: str) -> str:
    """Accent-stripped lowercase canonical string for reliable player/team matching."""
    nfkd = unicodedata.normalize("NFKD", name or "")
    ascii_str = "".join(ch for ch in nfkd if not unicodedata.combining(ch))
    cleaned = re.sub(r"[^a-z0-9\s]", " ", ascii_str.lower())
    return re.sub(r"\s+", " ", cleaned).strip()


def normalize_position(raw_position: str | None) -> tuple[str | None, list[str]]:
    """
    Map provider position strings (e.g. Understat 'F S', 'AMC', 'DR', 'DMC', 'FWL', 'GK')
    into (primary_canonical_position, secondary_canonical_positions).

    Returns (None, []) when position data is genuinely unavailable.
    """
    if not raw_position:
        return None, []

    tokens = [t.strip().upper() for t in re.split(r"[\s,;/|]+", raw_position) if t.strip()]
    # 'S' / 'SUB' in Understat indicates substitute appearances, not a pitch position
    positional_tokens = [t for t in tokens if t not in {"S", "SUB"}]
    if not positional_tokens:
        return None, []

    token_map = {
        "GK": "GK",
        "GOALKEEPER": "GK",
        "DC": "CB",
        "CB": "CB",
        "D": "CB",
        "DF": "CB",
        "DEFENDER": "CB",
        "DR": "FB",
        "DL": "FB",
        "DMR": "FB",
        "DML": "FB",
        "RB": "FB",
        "LB": "FB",
        "RWB": "FB",
        "LWB": "FB",
        "FB": "FB",
        "DMC": "CDM",
        "CDM": "CDM",
        "DM": "CDM",
        "MC": "CM",
        "CM": "CM",
        "M": "CM",
        "MF": "CM",
        "MIDFIELDER": "CM",
        "MR": "W",
        "ML": "W",
        "AMR": "W",
        "AML": "W",
        "FWR": "W",
        "FWL": "W",
        "RW": "W",
        "LW": "W",
        "W": "W",
        "WINGER": "W",
        "AMC": "CAM",
        "CAM": "CAM",
        "AM": "CAM",
        "FW": "ST",
        "F": "ST",
        "ST": "ST",
        "CF": "ST",
        "STRIKER": "ST",
        "FORWARD": "ST",
    }

    mapped: list[str] = []
    for tok in positional_tokens:
        canonical = token_map.get(tok)
        if canonical and canonical not in mapped:
            mapped.append(canonical)

    if not mapped:
        return None, []
    return mapped[0], mapped[1:]


def normalize_shot_outcome(raw_outcome: str) -> str:
    """Standardize provider shot outcomes into Goal / Saved / Missed / Blocked / Other."""
    key = (raw_outcome or "").strip().lower()
    if key == "goal":
        return "Goal"
    if key in {"savedshot", "saved", "saved_shot"}:
        return "Saved"
    if key in {"missedshots", "missed", "missed_shot", "shotonpost", "post"}:
        return "Missed"
    if key in {"blockedshot", "blocked", "blocked_shot"}:
        return "Blocked"
    return "Other"


def understat_to_metric_coords(raw_x: float, raw_y: float) -> tuple[float, float]:
    """
    Convert Understat normalized coordinates X, Y in [0, 1] to canonical 105m x 68m pitch coordinates
    oriented left-to-right (x=105 is opponent goal line; y=0 is top/left touchline in SVG,
    y=68 is bottom/right touchline in SVG).

    In Understat:
      - X = 0.0 is own goal line, X = 1.0 is opponent goal line.
      - Y = 1.0 is left touchline (facing opponent goal), Y = 0.0 is right touchline.
    Therefore in standard top-down SVG coordinates (origin top-left):
      - norm_x = raw_x * 105.0
      - norm_y = (1.0 - raw_y) * 68.0
    """
    norm_x = round(raw_x * PITCH_LENGTH_M, 4)
    norm_y = round((1.0 - raw_y) * PITCH_WIDTH_M, 4)
    return norm_x, norm_y


@dataclass
class ProviderLeaguePlayer:
    external_player_id: str
    player_name: str
    team_name: str
    league_code: str
    season_year: int
    raw_position: str | None
    matches: int | None
    minutes: int | None
    goals: int | None
    assists: int | None
    shots: int | None
    key_passes: int | None
    xg: float | None
    npxg: float | None
    npg: int | None
    xa: float | None
    xg_chain: float | None
    xg_buildup: float | None
    yellow_cards: int | None
    red_cards: int | None
    source: str
    retrieved_at: datetime


@dataclass
class ProviderShot:
    external_shot_id: str
    external_match_id: str
    season_year: int
    match_date: datetime | None
    home_team: str
    away_team: str
    venue: str  # "Home" | "Away"
    opponent: str
    minute: int | None
    half: str
    raw_x: float
    raw_y: float
    norm_x: float
    norm_y: float
    xg: float
    raw_outcome: str
    outcome: str
    shot_type: str | None
    situation: str | None
    assisted_by: str | None
    last_action: str | None
    home_goals_at_match: int | None
    away_goals_at_match: int | None
    source: str
    retrieved_at: datetime


@dataclass
class ProviderMatchStat:
    external_match_id: str
    season_year: int
    match_date: datetime | None
    home_team: str
    away_team: str
    home_goals: int | None
    away_goals: int | None
    team_name: str | None
    opponent_name: str | None
    venue: str | None
    position_played: str | None
    minutes: int | None
    goals: int | None
    assists: int | None
    shots: int | None
    key_passes: int | None
    xg: float | None
    npxg: float | None
    npg: int | None
    xa: float | None
    xg_chain: float | None
    xg_buildup: float | None
    roster_id: str | None
    source: str
    retrieved_at: datetime


@dataclass
class ProviderPlayerSeasonHistory:
    season_year: int
    team_name: str
    raw_position: str | None
    matches: int | None
    minutes: int | None
    goals: int | None
    assists: int | None
    shots: int | None
    key_passes: int | None
    xg: float | None
    npxg: float | None
    npg: int | None
    xa: float | None
    xg_chain: float | None
    xg_buildup: float | None
    yellow_cards: int | None
    red_cards: int | None
    source: str
    retrieved_at: datetime


@dataclass
class ProviderPlayerBundle:
    external_player_id: str
    player_name: str | None
    seasons: list[ProviderPlayerSeasonHistory] = field(default_factory=list)
    matches: list[ProviderMatchStat] = field(default_factory=list)
    shots: list[ProviderShot] = field(default_factory=list)
    source: str = "understat"
    http_status: int = 200
    raw_metadata: dict[str, Any] = field(default_factory=dict)


class ProviderError(RuntimeError):
    def __init__(self, message: str, *, status_code: int | None = None, source: str = "unknown"):
        super().__init__(message)
        self.status_code = status_code
        self.source = source


class BaseDataProvider(ABC):
    source_name: str

    @abstractmethod
    async def fetch_league_players(
        self, league_code: str, season_year: int
    ) -> tuple[list[ProviderLeaguePlayer], int]:
        """Fetch all player season rows for a league and season."""

    @abstractmethod
    async def fetch_player_bundle(self, external_player_id: str) -> ProviderPlayerBundle:
        """Fetch full historical season stats, match logs, and shot coordinates for a player."""
