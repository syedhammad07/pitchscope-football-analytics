import type {
  BestXIResponse,
  ComparisonResponse,
  ContextAdjustedResponse,
  DataQualityResponse,
  ExpectationsResponse,
  FinancialResponse,
  FormPeakResponse,
  MatchLogItem,
  MatchStoryResponse,
  PlayerEventsResponse,
  PlayerProfileResponse,
  PlayerReportResponse,
  PlayerSearchResult,
  PlayerSeasonDashboardResponse,
  ScatterExplorerResponse,
  ScoutingRecommendResponse,
  ShootingHeatmapResponse,
  ShotmapResponse,
  SimilarPlayersResponse,
  SyncedCompetitionItem,
  TacticalProfileResponse,
  TeamAnalysisResponse,
  TeamListItem,
  WatchlistItem,
} from "../types/api";

async function fetchJson<T>(
  path: string,
  params?: Record<string, string | number | boolean | undefined | null>,
  method: "GET" | "POST" | "DELETE" = "GET"
): Promise<T> {
  const url = new URL(path, window.location.origin);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") {
        url.searchParams.set(k, String(v));
      }
    }
  }
  const resp = await fetch(url.toString(), { method });
  if (!resp.ok) {
    const detail = await resp.text();
    throw new Error(`API ${resp.status}: ${detail}`);
  }
  return resp.json() as Promise<T>;
}

export const api = {
  health: () =>
    fetchJson<{ status: string; counts: Record<string, number> }>("/api/health"),

  listCompetitions: () => fetchJson<SyncedCompetitionItem[]>("/api/competitions"),

  searchPlayers: (q: string, position?: string, limit = 40, league?: string) =>
    fetchJson<PlayerSearchResult[]>("/api/players/search", { q, position, limit, league }),

  getPlayerProfile: (playerId: number) =>
    fetchJson<PlayerProfileResponse>(`/api/players/${playerId}`),

  getSeasonDashboard: (
    playerId: number,
    seasonYear: number,
    positionOverride?: string,
    source?: string,
    competitionCode?: string
  ) =>
    fetchJson<PlayerSeasonDashboardResponse>(
      `/api/players/${playerId}/seasons/${seasonYear}/dashboard`,
      { position_override: positionOverride, source, competition_code: competitionCode }
    ),

  getShots: (
    playerId: number,
    seasonYear: number,
    filters: { outcome?: string; half?: string; venue?: string; match_id?: number }
  ) =>
    fetchJson<ShotmapResponse>(`/api/players/${playerId}/seasons/${seasonYear}/shots`, filters),

  getHeatmap: (
    playerId: number,
    seasonYear: number,
    params: { mode: "frequency" | "goals" | "xg"; half?: string; venue?: string; match_id?: number }
  ) =>
    fetchJson<ShootingHeatmapResponse>(
      `/api/players/${playerId}/seasons/${seasonYear}/heatmap`,
      params
    ),

  getMatches: (playerId: number, seasonYear: number) =>
    fetchJson<MatchLogItem[]>(`/api/players/${playerId}/seasons/${seasonYear}/matches`),

  getEvents: (playerId: number, seasonYear: number, eventType?: string) =>
    fetchJson<PlayerEventsResponse>(`/api/players/${playerId}/seasons/${seasonYear}/events`, {
      event_type: eventType,
    }),

  getDataQuality: () => fetchJson<DataQualityResponse>("/api/data-quality"),

  getExpectations: (
    playerId: number,
    seasonYear: number,
    positionOverride?: string,
    competitionCode?: string
  ) =>
    fetchJson<ExpectationsResponse>(`/api/players/${playerId}/seasons/${seasonYear}/expectations`, {
      position_override: positionOverride,
      competition_code: competitionCode,
    }),

  syncFinancials: (playerId: number, force = false) =>
    fetchJson<Record<string, unknown>>(
      `/api/players/${playerId}/financial/sync`,
      { force },
      "POST"
    ),

  getFinancials: (playerId: number, seasonYear?: number, positionOverride?: string) =>
    fetchJson<FinancialResponse>(`/api/players/${playerId}/financial`, {
      season_year: seasonYear,
      position_override: positionOverride,
    }),

  getFormPeak: (playerId: number, seasonYear?: number, window = 5, positionOverride?: string) =>
    fetchJson<FormPeakResponse>(`/api/players/${playerId}/form-peak`, {
      season_year: seasonYear,
      window,
      position_override: positionOverride,
    }),

  comparePlayers: (playerIds: number[], positionOverride?: string) =>
    fetchJson<ComparisonResponse>("/api/compare", {
      player_ids: playerIds.join(","),
      position_override: positionOverride,
    }),

  generateReport: (playerId: number, seasonYear: number, positionOverride?: string) =>
    fetchJson<PlayerReportResponse>(
      `/api/players/${playerId}/seasons/${seasonYear}/report`,
      { position_override: positionOverride },
      "POST"
    ),

  scoutingRecommend: (params: {
    position?: string;
    competition_code?: string;
    archetype?: string;
    preset?: string;
    min_minutes?: number;
    min_percentile?: number;
    max_budget_eur?: number;
    limit?: number;
  }) => fetchJson<ScoutingRecommendResponse>("/api/scouting/recommend", params),

  getSimilarPlayers: (playerId: number, positionOverride?: string, limit = 8) =>
    fetchJson<SimilarPlayersResponse>(`/api/players/${playerId}/similar`, {
      position_override: positionOverride,
      limit,
    }),

  listTeams: () => fetchJson<TeamListItem[]>("/api/teams"),

  getTeamAnalysis: (teamId: number, seasonYear?: number) =>
    fetchJson<TeamAnalysisResponse>(`/api/teams/${teamId}/analysis`, {
      season_year: seasonYear,
    }),

  getTacticalProfile: (playerId: number, seasonYear: number) =>
    fetchJson<TacticalProfileResponse>(`/api/players/${playerId}/seasons/${seasonYear}/tactical`),

  getContextAdjusted: (playerId: number, seasonYear: number, competitionCode?: string) =>
    fetchJson<ContextAdjustedResponse>(`/api/players/${playerId}/seasons/${seasonYear}/context`, {
      competition_code: competitionCode,
    }),

  getMatchStory: (matchId: number) =>
    fetchJson<MatchStoryResponse>(`/api/matches/${matchId}/story`),

  getBestXI: (params: { competition_code?: string; formation?: string; min_minutes?: number }) =>
    fetchJson<BestXIResponse>("/api/best-xi", params),

  getScatterExplorer: (params: {
    position?: string;
    competition_code?: string;
    x_metric?: string;
    y_metric?: string;
    min_minutes?: number;
    limit?: number;
  }) => fetchJson<ScatterExplorerResponse>("/api/analytics/scatter", params),

  listWatchlist: () => fetchJson<WatchlistItem[]>("/api/watchlist"),

  addToWatchlist: (params: {
    player_id: number;
    tag?: string;
    note?: string;
    competition_code?: string;
  }) =>
    fetchJson<Record<string, unknown>>("/api/watchlist", params, "POST"),

  removeFromWatchlist: (playerId: number) =>
    fetchJson<{ removed: boolean; player_id: number }>(
      `/api/watchlist/${playerId}`,
      undefined,
      "DELETE"
    ),
};
