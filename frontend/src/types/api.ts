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

export interface SyncedCompetitionItem {
  code: string;
  name: string;
  country: string | null;
  season_year: number;
  season_label: string;
  player_records: number;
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
  latest_competition_code: string | null;
  latest_competition_name: string | null;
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

// --- Phase 5: Expectations & Percentiles ---
export interface MetricPercentileItem {
  key: string;
  label: string;
  unit: string;
  value: number;
  peer_median: number;
  peer_p25: number;
  peer_p75: number;
  percentile: number;
  higher_is_better: boolean;
  weight: number;
  player_other_seasons_avg: number | null;
  vs_median_delta: number;
}

export interface ExpectationsResponse {
  player_id: number;
  player_name: string;
  position_evaluated: CanonicalPosition;
  position_label: string;
  competition_code: string;
  competition_name: string;
  season_year: number;
  season_label: string;
  source: string;
  classification: string;
  composite_percentile: number | null;
  rationale: string;
  sample_confidence: { tier: string; minutes: number; note: string };
  cohort: { scope: string; peer_count: number; min_minutes: number };
  expected_vs_actual: Array<{
    metric: string;
    actual: number;
    expected: number;
    delta: number;
    interpretation: string;
  }>;
  sustainability: string[];
  metric_percentiles: MetricPercentileItem[];
  strengths: Array<{ metric: string; percentile: number; value: number; peer_median: number; evidence: string }>;
  weaknesses: Array<{ metric: string; percentile: number; value: number; peer_median: number; evidence: string }>;
}

// --- Phase 6: Transfer & Financial Value ---
export interface FinancialResponse {
  player_id: number;
  player_name: string;
  position_evaluated: CanonicalPosition;
  has_financial_data: boolean;
  source: string | null;
  summary: {
    reference_transfer: {
      from_club: string | null;
      to_club: string | null;
      date: string | null;
      fee_eur: number | null;
      fee_type: string | null;
      fee_reliability: string;
    } | null;
    current_market_value_eur: number | null;
    current_market_value_date: string | null;
    peak_market_value_eur: number | null;
    peak_market_value_date: string | null;
    market_value_change_vs_fee_eur: number | null;
    market_value_change_pct: number | null;
    synced_appearances: number;
    synced_minutes: number;
    cost_per_appearance_eur: number | null;
    cost_per_90_eur: number | null;
    cost_per_goal_contribution_eur: number | null;
  } | null;
  evaluations: {
    sporting_performance: string;
    financial_performance: string;
    transfer_value: string;
  };
  notes: string[];
  transfers: Array<{
    id: number;
    from_club: string | null;
    to_club: string | null;
    transfer_date: string | null;
    fee_eur: number | null;
    fee_type: string | null;
    fee_reliability: string;
    source: string;
  }>;
  market_value_history: Array<{
    date: string;
    value_eur: number;
    club: string | null;
    source: string;
  }>;
}

// --- Phase 7: Current Form, Career Peak & Timeline ---
export interface WindowAggregate {
  matches: number;
  minutes: number;
  date_from?: string | null;
  date_to?: string | null;
  index_avg: number | null;
  goals?: number;
  assists?: number;
  xg?: number;
  xa?: number;
  goals_per_90?: number | null;
  assists_per_90?: number | null;
  xg_per_90?: number | null;
  xa_per_90?: number | null;
  progressive_passes_per_90?: number | null;
  defensive_actions_per_90?: number | null;
}

export interface FormPeakResponse {
  player_id: number;
  player_name: string;
  position_evaluated: CanonicalPosition;
  position_label: string;
  form: {
    requested_window: number;
    actual_window: number;
    classification: string;
    vs_season_pct: number | null;
    vs_previous_window_pct: number | null;
    recent: WindowAggregate;
    previous_window: WindowAggregate | null;
    season_average: WindowAggregate;
    career_recorded_average: WindowAggregate;
    venue_split: {
      home_matches: number;
      away_matches: number;
      home_index: number | null;
      away_index: number | null;
    };
    note: string;
  };
  rolling_series: Array<{
    match_id: number;
    date: string | null;
    opponent: string | null;
    venue: string | null;
    minutes: number | null;
    match_index: number;
    rolling_5_index: number;
    xg: number;
    xa: number;
    goals: number;
  }>;
  career_peak: {
    best_season: Record<string, any> | null;
    current_season: Record<string, any> | null;
    best_calendar_year: (WindowAggregate & { year: number }) | null;
    best_5_match_stretch: WindowAggregate | null;
    best_10_match_stretch: WindowAggregate | null;
    best_20_match_stretch: WindowAggregate | null;
    peak_vs_current: Array<{
      metric: string;
      unit: string;
      career_peak: number | null;
      current_season: number | null;
      difference: number | null;
    }>;
    trajectory: { stage: string; confidence: string; explanation: string };
    coverage_note: string;
  };
  timeline: Array<{
    type: "season" | "transfer" | "milestone";
    date: string;
    season_year: number;
    title: string;
    club: string | null;
    position: string | null;
    is_peak: boolean;
    details: string;
  }>;
}

// --- Phase 8: Player Comparison ---
export interface ComparisonResponse {
  evaluation_position: CanonicalPosition;
  evaluation_position_label: string;
  players: Array<{
    player_id: number;
    player_name: string;
    team_name: string | null;
    primary_position: string | null;
    competition_name: string;
    season_label: string;
    season_year: number;
    source: string;
    matches: number | null;
    minutes: number | null;
    goals: number | null;
    assists: number | null;
    xg: number | null;
    xa: number | null;
    goals_per_90: number | null;
    assists_per_90: number | null;
    xg_per_90: number | null;
    xa_per_90: number | null;
    progressive_passes_per_90: number | null;
    progressive_carries_per_90: number | null;
    defensive_actions_per_90: number | null;
    composite_percentile: number | null;
    expectations_classification: string;
    current_form: string;
    market_value_eur: number | null;
    latest_transfer_fee_eur: number | null;
  }>;
  radar_data: Array<Record<string, string | number>>;
  limitations: string[];
}

// --- Phase 9: 7-Section Player Evaluation Report ---
export interface PlayerReportResponse {
  header: {
    player: string;
    position: string;
    position_label: string;
    club: string;
    league: string;
    season: string;
    transfer_fee: string;
    market_value: string;
    source: string;
  };
  sections: {
    overall_performance: {
      observations: string;
      interpretation: string;
      highlights: string[];
    };
    strengths: string[];
    weaknesses: string[];
    performance_vs_expectations: {
      classification: string;
      composite_percentile: number | null;
      sample_confidence: { tier: string; minutes: number; note: string };
      evidence: string[];
    };
    financial_evaluation: {
      observations: string;
      verdicts: {
        sporting_performance: string;
        financial_performance: string;
        transfer_value: string;
      };
      notes: string[];
    };
    form_and_peak: {
      form_observations: string;
      peak_observations: string;
      trajectory: { stage: string; confidence: string; explanation: string };
    };
    final_conclusion: Array<{
      q: string;
      observation: string;
      interpretation: string;
    }>;
  };
  data_limitations: string[];
  ai_executive_summary: string | null;
  generator: string;
  generated_at: string;
  markdown: string;
}

// --- Expansion: ML Similarity, Scouting & Transfer Recommender, Team Analysis ---
export interface SimilarPlayersResponse {
  target_player_id: number;
  target_player_name: string;
  target_team?: string | null;
  target_competition?: string;
  position: CanonicalPosition;
  position_label?: string;
  archetype: string | null;
  composite_percentile?: number;
  peer_pool_size?: number;
  silhouette_score?: number | null;
  similar_players: Array<{
    player_id: number;
    player_name: string;
    team_name: string | null;
    competition_name: string;
    season_label: string;
    minutes: number;
    composite_percentile: number;
    archetype: string;
    market_value_eur: number | null;
    similarity_pct: number;
    cosine_raw: number;
    shared_traits: string[];
  }>;
  note?: string;
}

export interface ScoutingClusterSummary {
  position?: string;
  cluster_id: number;
  archetype: string;
  player_count: number;
  signature_traits: Array<{ metric: string; z_score: number }>;
}

export interface ScoutingRecommendationItem {
  player_id: number;
  player_name: string;
  team_name: string | null;
  position: CanonicalPosition;
  position_label: string;
  competition_code: string;
  competition_name: string;
  season_label: string;
  season_year: number;
  matches: number | null;
  minutes: number;
  goals: number;
  assists: number | null;
  xg: number | null;
  xa: number | null;
  composite_percentile: number;
  suitability_score: number;
  archetype: string;
  market_value_eur: number | null;
  budget_status: string;
  tags: string[];
  reasons: string[];
}

export interface ScoutingRecommendResponse {
  filters: Record<string, unknown>;
  summary: {
    total_evaluated: number;
    matching_candidates: number;
    players_with_synced_market_value: number;
    avg_cluster_silhouette: number | null;
  };
  available_archetypes: string[];
  clusters: ScoutingClusterSummary[];
  recommendations: ScoutingRecommendationItem[];
  notes: string[];
}

export interface TeamListItem {
  team_id: number;
  team_name: string;
  competition_code: string;
  competition_name: string;
  season_year: number;
  season_label: string;
  squad_size: number;
  total_minutes: number;
  total_goals: number;
  total_xg: number;
}

export interface TeamAnalysisResponse {
  team_id: number;
  team_name: string;
  competition_code: string;
  competition_name: string;
  season_year: number;
  season_label: string;
  record: {
    matches_synced: number;
    wins: number;
    draws: number;
    losses: number;
    goals_for: number;
    goals_against: number;
    goal_difference: number;
  };
  attacking_efficiency: {
    goals_scored: number;
    assists: number;
    total_shots: number;
    total_xg: number;
    goals_minus_xg: number;
    xg_per_shot: number | null;
    total_xa: number;
  };
  progression_and_defense: {
    pass_accuracy_pct: number | null;
    progressive_passes: number;
    progressive_carries: number;
    tackles_won: number;
    interceptions: number;
    pressures: number;
  };
  market_value_coverage: {
    synced_players: number;
    squad_size: number;
    synced_total_eur: number | null;
    note: string;
  };
  positional_depth: Array<{
    position: CanonicalPosition;
    position_label: string;
    players_used: number;
    regulars_180_plus: number;
    total_minutes: number;
    weighted_percentile: number | null;
    status: string;
    lead_player: string | null;
    lead_player_id: number | null;
  }>;
  recruitment_gaps: Array<{
    position: CanonicalPosition;
    position_label: string;
    reason: string;
    severity: string;
    suggested_targets: Array<{
      player_id: number;
      player_name: string;
      team_name: string | null;
      archetype: string;
      composite_percentile: number;
      suitability_score: number;
    }>;
  }>;
  squad_roster: Array<{
    player_id: number;
    player_name: string;
    position: CanonicalPosition;
    matches: number | null;
    minutes: number;
    goals: number;
    assists: number;
    xg: number;
    xa: number;
    composite_percentile: number | null;
    archetype: string | null;
    market_value_eur: number | null;
  }>;
}

// --- Tactical Intelligence: Pass Sonar, Match Story, Best XI & Persistent Watchlist ---
export interface PassSonarBin {
  bin: number;
  angle_deg: number;
  count: number;
  norm_volume: number;
  avg_length_m: number;
  completion_pct: number | null;
}

export interface XtGridCell {
  col: number;
  row: number;
  x_start: number;
  y_start: number;
  width: number;
  height: number;
  xt_added: number;
  actions: number;
  intensity: number;
}

export interface ChanceVectorItem {
  id: number;
  minute: number | null;
  x: number;
  y: number;
  end_x: number;
  end_y: number;
  xa: number;
  is_assist: boolean;
  is_cross: boolean;
  recipient_name: string | null;
}

export interface TacticalProfileResponse {
  player_id: number;
  player_name: string;
  season_year: number;
  total_events: number;
  passes_analyzed?: number;
  zone_14_actions: number;
  zone_14_share_pct?: number;
  pass_sonar: PassSonarBin[];
  lanes: Array<{ lane: string; count: number; share_pct: number }>;
  thirds: Array<{ third: string; count: number; share_pct: number }>;
  expected_threat?: {
    model: string;
    xt_total_added: number;
    xt_pass_added: number;
    xt_carry_added: number;
    xt_net: number;
    xt_per_90: number | null;
    actions_evaluated: number;
    grid: XtGridCell[];
  };
  chance_vectors?: ChanceVectorItem[];
}

export interface PassNetworkNode {
  player_id: number;
  player_name: string;
  position: string | null;
  minutes: number;
  avg_x: number;
  avg_y: number;
  actions: number;
  passes: number;
}

export interface PassNetworkEdge {
  from_id: number;
  to_id: number;
  count: number;
}

export interface TeamPassNetwork {
  team_name: string;
  nodes: PassNetworkNode[];
  edges: PassNetworkEdge[];
}

export interface MatchStoryResponse {
  match_id: number;
  match_date: string | null;
  competition_code: string | null;
  home_team: string;
  away_team: string;
  home_goals: number | null;
  away_goals: number | null;
  home_xg: number;
  away_xg: number;
  home_shots: number;
  away_shots: number;
  xg_race: Array<{
    minute: number;
    home_xg: number;
    away_xg: number;
    event: string | null;
    is_goal?: boolean;
    team?: "Home" | "Away";
  }>;
  shots: Array<{
    id: number;
    player_id: number;
    player_name: string;
    team: "Home" | "Away";
    team_name: string;
    minute: number | null;
    x: number;
    y: number;
    xg: number;
    outcome: string;
    shot_type: string | null;
    situation: string | null;
  }>;
  top_performers: Array<{
    player_id: number;
    player_name: string;
    team_name: string | null;
    venue: string | null;
    position: string | null;
    minutes: number | null;
    goals: number;
    assists: number;
    xg: number;
    xa: number;
    progressive_actions: number;
    defensive_actions: number;
    impact_score: number;
  }>;
  has_exact_pass_links?: boolean;
  passing_networks?: {
    home: TeamPassNetwork;
    away: TeamPassNetwork;
  };
}

export interface ScatterMetricDef {
  key: string;
  label: string;
  unit: string;
}

export interface ScatterPoint {
  player_id: number;
  player_name: string;
  team_name: string | null;
  position: CanonicalPosition;
  competition_code: string;
  competition_name: string;
  season_label: string;
  minutes: number;
  x: number;
  y: number;
  composite_percentile: number | null;
  archetype: string | null;
}

export interface ScatterExplorerResponse {
  position: string;
  competition_code: string;
  min_minutes: number;
  x_metric: ScatterMetricDef;
  y_metric: ScatterMetricDef;
  available_metrics: ScatterMetricDef[];
  player_count: number;
  median_x: number | null;
  median_y: number | null;
  points: ScatterPoint[];
}

export interface BestXIPlayerSlot {
  slot: string;
  position: CanonicalPosition;
  x: number;
  y: number;
  player_id: number | null;
  player_name: string;
  team_name: string | null;
  competition_code: string | null;
  competition_name: string | null;
  season_label: string | null;
  minutes: number;
  goals: number;
  assists: number;
  xg: number;
  xa: number;
  composite_percentile: number | null;
  archetype: string | null;
}

export interface BestXIResponse {
  competition_code: string;
  competition_name: string;
  formation: string;
  available_formations: string[];
  min_minutes: number;
  avg_composite_percentile: number | null;
  total_goals: number;
  total_assists: number;
  total_xg: number;
  total_xa: number;
  lineup: BestXIPlayerSlot[];
}

export interface WatchlistItem {
  id: number;
  player_id: number;
  player_name: string;
  position: CanonicalPosition | null;
  team_name: string | null;
  competition_code: string | null;
  competition_name: string | null;
  minutes: number | null;
  goals: number | null;
  tag: string;
  note: string | null;
  updated_at: string | null;
}

// --- Research Rigor: Possession-Adjusted (PAdj) & Game-State Splits ---
export interface PAdjMetricRow {
  key: string;
  label: string;
  raw_total: number;
  padj_total: number;
  raw_per_90: number | null;
  padj_per_90: number | null;
  delta_per_90: number | null;
  pct_shift: number | null;
}

export interface PAdjMatchSeriesItem {
  match_id: number;
  date: string | null;
  opponent: string | null;
  venue: string;
  minutes: number;
  team_possession_pct: number;
  padj_multiplier: number;
  raw_tackles_int: number;
  padj_tackles_int: number;
  raw_pressures: number;
  padj_pressures: number;
}

export interface GameStateSplitRow {
  state: "Drawing" | "Leading" | "Trailing";
  est_minutes: number;
  minute_share_pct: number;
  shots: number;
  goals: number;
  xg: number;
  xg_per_shot: number | null;
  key_passes: number;
  xa: number;
  progressive_actions: number;
  xt_added: number;
  defensive_actions: number;
  xg_per_90: number | null;
  xa_per_90: number | null;
  shots_per_90: number | null;
  progressive_per_90: number | null;
  xt_per_90: number | null;
  defensive_per_90: number | null;
  sample_sufficient: boolean;
}

export interface ContextAdjustedResponse {
  player_id: number;
  player_name: string;
  season_year: number;
  season_label?: string;
  competition_code: string | null;
  competition_name?: string;
  matches_analyzed: number;
  minutes_analyzed: number;
  padj: {
    formula: string;
    avg_team_possession_pct: number;
    effective_multiplier: number;
    matches_with_possession: number;
    metrics: PAdjMetricRow[];
    match_series: PAdjMatchSeriesItem[];
  } | null;
  game_states: {
    states: GameStateSplitRow[];
    own_goal_discrepancy_matches: number;
  } | null;
  insights: string[];
  methodology_notes: string[];
}
