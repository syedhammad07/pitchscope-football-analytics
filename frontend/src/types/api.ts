export type CanonicalPosition = "GK" | "CB" | "FB" | "CDM" | "CM" | "CAM" | "W" | "ST";

export const POSITION_LABELS: Record<CanonicalPosition, string> = {
  GK: "Goalkeeper",
  CB: "Centre-Back",
  FB: "Full-Back / Wing-Back",
  CDM: "Defensive Midfielder",
  CM: "Central Midfielder",
  CAM: "Attacking Midfielder",
  W: "Winger",
  ST: "Striker / Centre-Forward",
};

export interface ProvenanceMeta {
  source: string;
  retrieved_at: string | null;
  season: string | null;
  competition: string | null;
  definition: string | null;
  unit: string | null;
}

export interface PlayerSearchResult {
  id: number;
  full_name: string;
  primary_position: CanonicalPosition | null;
  position_label: string | null;
  secondary_positions: string[];
  current_team: string | null;
  external_ids: Record<string, string>;
  latest_season: number | null;
  latest_goals: number | null;
  latest_minutes: number | null;
}

export interface PlayerSeasonOverview {
  season_year: number;
  season_label: string;
  competition_code: string;
  competition_name: string;
  team_name: string | null;
  raw_position: string | null;
  canonical_position: string | null;
  matches: number | null;
  minutes: number | null;
  goals: number | null;
  assists: number | null;
  shots: number | null;
  xg: number | null;
  xa: number | null;
  source: string;
  retrieved_at: string | null;
}

export interface PlayerProfileResponse {
  id: number;
  full_name: string;
  primary_position: CanonicalPosition | null;
  position_label: string | null;
  raw_position: string | null;
  secondary_positions: string[];
  current_team: string | null;
  historical_clubs: string[];
  external_ids: Record<string, string>;
  available_seasons: PlayerSeasonOverview[];
  last_synced_at: string | null;
  has_shot_data: boolean;
  has_match_data: boolean;
}

export interface LeagueRankingSummary {
  ranking_type: string;
  metric_key: string;
  rank: number | null;
  tied: boolean;
  total_ranked_players: number;
  leader_name: string | null;
  leader_value: number | null;
  player_value: number | null;
  competition: string | null;
  season: string | null;
  note: string | null;
}

export interface SeasonTotals {
  goals: number | null;
  assists: number | null;
  shots: number | null;
  key_passes: number | null;
  total_xg: number | null;
  total_npxg: number | null;
  total_xa: number | null;
  xg_per_shot: number | null;
  goals_minus_xg: number | null;
  goals_per_90: number | null;
  assists_per_90: number | null;
  xg_per_90: number | null;
  xa_per_90: number | null;
  xg_chain: number | null;
  xg_buildup: number | null;
  minutes_played: number | null;
  matches_played: number | null;
}

export interface PlayerSeasonDashboardResponse {
  player_id: number;
  player_name: string;
  position_evaluated: CanonicalPosition | null;
  position_label: string | null;
  team_name: string | null;
  competition_code: string;
  competition_name: string;
  season_year: number;
  season_label: string;
  season_totals: SeasonTotals;
  position_metrics: Record<string, number | null>;
  league_ranking: LeagueRankingSummary;
  unavailable_metrics: string[];
  provenance: ProvenanceMeta;
  validation: Record<string, unknown> | null;
}

export interface ShotItem {
  id: number;
  external_shot_id: string;
  match_id: number | null;
  external_match_id: string | null;
  match_date: string | null;
  home_team: string | null;
  away_team: string | null;
  venue: "Home" | "Away" | null;
  opponent: string | null;
  minute: number | null;
  half: "1st Half" | "2nd Half" | null;
  raw_x: number;
  raw_y: number;
  norm_x: number;
  norm_y: number;
  xg: number;
  raw_outcome: string;
  outcome: "Goal" | "Saved" | "Missed" | "Blocked" | "Other";
  shot_type: string | null;
  situation: string | null;
  assisted_by: string | null;
  last_action: string | null;
  source: string;
}

export interface ShotmapResponse {
  player_id: number;
  player_name: string;
  season_year: number;
  season_label: string;
  total_shots: number;
  goals: number;
  total_xg: number;
  xg_per_shot: number | null;
  filters_applied: Record<string, unknown>;
  shots: ShotItem[];
  provenance: ProvenanceMeta;
}

export interface HeatmapCell {
  x: number;
  y: number;
  intensity: number;
  raw_density: number;
}

export interface ShootingHeatmapResponse {
  mode: "frequency" | "goals" | "xg";
  heatmap_type: string;
  note: string;
  shot_count: number;
  total_weight: number;
  bounds: { x_min: number; x_max: number; y_min: number; y_max: number };
  grid_x: number;
  grid_y: number;
  max_intensity: number;
  spatial_summary?: {
    avg_shot_distance_m: number;
    central_zone_share_pct: number;
    wide_zone_share_pct: number;
  };
  cells: HeatmapCell[];
  source: string;
}

export interface MatchLogItem {
  match_id: number;
  external_match_id: string;
  match_date: string | null;
  home_team: string | null;
  away_team: string | null;
  home_goals: number | null;
  away_goals: number | null;
  team_name: string | null;
  opponent_name: string | null;
  venue: string | null;
  position_played: string | null;
  canonical_position: string | null;
  minutes: number | null;
  goals: number | null;
  assists: number | null;
  shots: number | null;
  key_passes: number | null;
  xg: number | null;
  xa: number | null;
  source: string;
}

export interface PitchEventItem {
  id: number;
  event_type: string;
  outcome: string | null;
  minute: number | null;
  norm_x: number | null;
  norm_y: number | null;
  end_norm_x: number | null;
  end_norm_y: number | null;
  qualifiers: Record<string, unknown>;
}

export interface PlayerEventsResponse {
  player_id: number;
  player_name: string;
  season_year: number;
  total_events: number;
  source: string | null;
  events: PitchEventItem[];
}

export interface DataQualityResponse {
  total_recent_fetches: number;
  failed_fetches: number;
  validation_failures: number;
  provider_status: Record<string, string>;
  recent_logs: Array<{
    id: number;
    source: string;
    entity_type: string;
    entity_key: string;
    status: string;
    http_status: number | null;
    records_ingested: number;
    validation_passed: boolean | null;
    error_message: string | null;
    fetched_at: string | null;
    expires_at: string | null;
  }>;
}
