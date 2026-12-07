import type {
  DataQualityResponse,
  MatchLogItem,
  PlayerEventsResponse,
  PlayerProfileResponse,
  PlayerSearchResult,
  PlayerSeasonDashboardResponse,
  ShootingHeatmapResponse,
  ShotmapResponse,
} from "../types/api";

async function fetchJson<T>(path: string, params?: Record<string, string | number | undefined | null>): Promise<T> {
  const url = new URL(path, window.location.origin);
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== "") {
        url.searchParams.set(k, String(v));
      }
    }
  }
  const resp = await fetch(url.toString());
  if (!resp.ok) {
    const detail = await resp.text();
    throw new Error(`API ${resp.status}: ${detail}`);
  }
  return resp.json() as Promise<T>;
}

export const api = {
  health: () =>
    fetchJson<{ status: string; counts: Record<string, number> }>("/api/health"),

  searchPlayers: (q: string, position?: string, limit = 40) =>
    fetchJson<PlayerSearchResult[]>("/api/players/search", { q, position, limit }),

  getPlayerProfile: (playerId: number) =>
    fetchJson<PlayerProfileResponse>(`/api/players/${playerId}`),

  getSeasonDashboard: (
    playerId: number,
    seasonYear: number,
    positionOverride?: string,
    source?: string
  ) =>
    fetchJson<PlayerSeasonDashboardResponse>(
      `/api/players/${playerId}/seasons/${seasonYear}/dashboard`,
      { position_override: positionOverride, source }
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
};
