import { useEffect, useMemo, useState } from "react";
import {
  Activity,
  Crosshair,
  Database,
  Flame,
  Layers,
  Search,
  ShieldCheck,
  Trophy,
  User,
} from "lucide-react";
import { api } from "./api/client";
import { MatchLogTable } from "./components/MatchLogTable";
import { PitchCanvas } from "./components/PitchCanvas";
import { PositionMetricsGrid } from "./components/PositionMetricsGrid";
import type {
  CanonicalPosition,
  DataQualityResponse,
  MatchLogItem,
  PlayerEventsResponse,
  PlayerProfileResponse,
  PlayerSearchResult,
  PlayerSeasonDashboardResponse,
  ShootingHeatmapResponse,
  ShotmapResponse,
} from "./types/api";
import { POSITION_LABELS } from "./types/api";

type TabKey = "overview" | "shots" | "events" | "matches" | "quality";
type PitchSubMode = "shotmap" | "frequency" | "goals" | "xg";

const ALL_POSITIONS: CanonicalPosition[] = ["GK", "CB", "FB", "CDM", "CM", "CAM", "W", "ST"];
const EVENT_FILTERS = [
  { key: "", label: "All Events" },
  { key: "Pass", label: "Key / Prog Passes" },
  { key: "ProgressiveCarry", label: "Prog Carries" },
  { key: "Tackle", label: "Tackles" },
  { key: "Interception", label: "Interceptions" },
  { key: "BallRecovery", label: "Recoveries" },
  { key: "Dribble", label: "Dribbles" },
  { key: "Goalkeeper", label: "GK Actions" },
];

export default function App() {
  // Navigation & Player Search
  const [activeTab, setActiveTab] = useState<TabKey>("overview");
  const [searchQuery, setSearchQuery] = useState("");
  const [posFilter, setPosFilter] = useState<string>("");
  const [players, setPlayers] = useState<PlayerSearchResult[]>([]);
  const [selectedPlayerId, setSelectedPlayerId] = useState<number | null>(null);

  // Player Profile & Season Context
  const [profile, setProfile] = useState<PlayerProfileResponse | null>(null);
  const [selectedSeason, setSelectedSeason] = useState<number | null>(null);
  const [positionOverride, setPositionOverride] = useState<string>("");

  // Dashboard & Spatial Data
  const [dashboard, setDashboard] = useState<PlayerSeasonDashboardResponse | null>(null);
  const [shotmap, setShotmap] = useState<ShotmapResponse | null>(null);
  const [heatmap, setHeatmap] = useState<ShootingHeatmapResponse | null>(null);
  const [matches, setMatches] = useState<MatchLogItem[]>([]);
  const [eventsData, setEventsData] = useState<PlayerEventsResponse | null>(null);
  const [dataQuality, setDataQuality] = useState<DataQualityResponse | null>(null);
  const [healthCounts, setHealthCounts] = useState<Record<string, number> | null>(null);

  // Shotmap & Event Filters
  const [pitchSubMode, setPitchSubMode] = useState<PitchSubMode>("shotmap");
  const [outcomeFilter, setOutcomeFilter] = useState<string>("");
  const [halfFilter, setHalfFilter] = useState<string>("");
  const [venueFilter, setVenueFilter] = useState<string>("");
  const [selectedMatchId, setSelectedMatchId] = useState<number | null>(null);
  const [zoomHalf, setZoomHalf] = useState<boolean>(true);
  const [eventTypeFilter, setEventTypeFilter] = useState<string>("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Initial health & quality load
  useEffect(() => {
    api
      .health()
      .then((h) => setHealthCounts(h.counts))
      .catch(() => {});
    api
      .getDataQuality()
      .then(setDataQuality)
      .catch(() => {});
  }, []);

  // Search players dynamically from backend DB
  useEffect(() => {
    const timer = setTimeout(() => {
      api
        .searchPlayers(searchQuery, posFilter || undefined, 50)
        .then((res) => {
          // Sort players with highest minutes / goals first for crisp discovery
          const sorted = [...res].sort(
            (a, b) => (b.latest_minutes ?? 0) - (a.latest_minutes ?? 0)
          );
          setPlayers(sorted);
          if (selectedPlayerId === null && sorted.length > 0) {
            // Prefer a player with high attacking + all-round activity on initial open
            const featured =
              sorted.find((p) => (p.latest_goals ?? 0) >= 8 && (p.latest_minutes ?? 0) >= 1500) ??
              sorted[0];
            setSelectedPlayerId(featured.id);
          }
        })
        .catch((err) => setError(String(err)));
    }, 150);
    return () => clearTimeout(timer);
  }, [searchQuery, posFilter]);

  // Load selected player profile
  useEffect(() => {
    if (selectedPlayerId === null) return;
    setError(null);
    setPositionOverride("");
    setSelectedMatchId(null);
    api
      .getPlayerProfile(selectedPlayerId)
      .then((p) => {
        setProfile(p);
        if (p.available_seasons.length > 0) {
          setSelectedSeason(p.available_seasons[0].season_year);
        } else {
          setSelectedSeason(null);
        }
      })
      .catch((err) => setError(String(err)));
  }, [selectedPlayerId]);

  // Load season dashboard, matches & events when player/season/override changes
  useEffect(() => {
    if (selectedPlayerId === null || selectedSeason === null) return;
    setLoading(true);
    setError(null);
    Promise.all([
      api.getSeasonDashboard(selectedPlayerId, selectedSeason, positionOverride || undefined),
      api.getMatches(selectedPlayerId, selectedSeason),
    ])
      .then(([dash, matchLogs]) => {
        setDashboard(dash);
        setMatches(matchLogs);
      })
      .catch((err) => setError(String(err)))
      .finally(() => setLoading(false));
  }, [selectedPlayerId, selectedSeason, positionOverride]);

  // Load filtered shots & KDE heatmap
  useEffect(() => {
    if (selectedPlayerId === null || selectedSeason === null) return;
    const hmMode = pitchSubMode === "shotmap" ? "frequency" : pitchSubMode;
    Promise.all([
      api.getShots(selectedPlayerId, selectedSeason, {
        outcome: outcomeFilter || undefined,
        half: halfFilter || undefined,
        venue: venueFilter || undefined,
        match_id: selectedMatchId ?? undefined,
      }),
      api.getHeatmap(selectedPlayerId, selectedSeason, {
        mode: hmMode,
        half: halfFilter || undefined,
        venue: venueFilter || undefined,
        match_id: selectedMatchId ?? undefined,
      }),
    ])
      .then(([s, hm]) => {
        setShotmap(s);
        setHeatmap(hm);
      })
      .catch(() => {});
  }, [selectedPlayerId, selectedSeason, pitchSubMode, outcomeFilter, halfFilter, venueFilter, selectedMatchId]);

  // Load genuine positional pitch events
  useEffect(() => {
    if (selectedPlayerId === null || selectedSeason === null) return;
    api
      .getEvents(selectedPlayerId, selectedSeason, eventTypeFilter || undefined)
      .then(setEventsData)
      .catch(() => {});
  }, [selectedPlayerId, selectedSeason, eventTypeFilter]);

  const seasonOptions = useMemo(() => {
    if (!profile) return [];
    const seen = new Set<number>();
    return profile.available_seasons.filter((s) => {
      if (seen.has(s.season_year)) return false;
      seen.add(s.season_year);
      return true;
    });
  }, [profile]);

  return (
    <div className="flex min-h-screen flex-col bg-[#080c14] text-slate-100 lg:flex-row">
      {/* Left Sidebar: Player Search & Roster Browser */}
      <aside className="flex w-full flex-col border-b border-slate-800/90 bg-[#0b101b] lg:h-screen lg:w-80 lg:shrink-0 lg:sticky lg:top-0 lg:border-b-0 lg:border-r">
        <div className="border-b border-slate-800/80 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
              <Crosshair className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-white">PitchScope</h1>
              <p className="text-[11px] text-slate-400">Football Analytics & Scouting</p>
            </div>
          </div>
          {healthCounts && (
            <div className="mt-3 flex items-center justify-between rounded-lg bg-slate-900/90 px-3 py-1.5 font-mono-num text-[11px] text-slate-400">
              <span>{healthCounts.players ?? 0} players</span>
              <span>•</span>
              <span>{healthCounts.shots ?? 0} shots</span>
              <span>•</span>
              <span>{healthCounts.events ?? 0} events</span>
            </div>
          )}
        </div>

        {/* Search & Position Filter */}
        <div className="space-y-2.5 border-b border-slate-800/80 p-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-500" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search players by name..."
              className="w-full rounded-xl border border-slate-800 bg-slate-950 py-2 pl-9 pr-3 text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-emerald-500/60"
            />
          </div>
          <div className="flex flex-wrap gap-1">
            <button
              onClick={() => setPosFilter("")}
              className={`rounded-md px-2 py-1 text-[10px] font-semibold transition-colors ${
                posFilter === ""
                  ? "bg-emerald-500 text-slate-950"
                  : "bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
              }`}
            >
              ALL
            </button>
            {ALL_POSITIONS.map((pos) => (
              <button
                key={pos}
                onClick={() => setPosFilter(posFilter === pos ? "" : pos)}
                className={`rounded-md px-2 py-1 text-[10px] font-semibold transition-colors ${
                  posFilter === pos
                    ? "bg-emerald-500 text-slate-950"
                    : "bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                }`}
              >
                {pos}
              </button>
            ))}
          </div>
        </div>

        {/* Scrollable Player List */}
        <div className="max-h-64 flex-1 overflow-y-auto p-2 lg:max-h-none">
          {players.length === 0 ? (
            <div className="p-4 text-center text-xs text-slate-500">No players match your filter.</div>
          ) : (
            <div className="space-y-1">
              {players.map((p) => {
                const active = p.id === selectedPlayerId;
                return (
                  <button
                    key={p.id}
                    onClick={() => setSelectedPlayerId(p.id)}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left transition-all ${
                      active
                        ? "bg-emerald-500/15 ring-1 ring-emerald-500/40"
                        : "hover:bg-slate-900/90"
                    }`}
                  >
                    <div className="min-w-0 pr-2">
                      <div className={`truncate text-xs font-semibold ${active ? "text-emerald-300" : "text-slate-100"}`}>
                        {p.full_name}
                      </div>
                      <div className="truncate text-[11px] text-slate-400">
                        {p.current_team ?? "Club N/A"}
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-0.5">
                      <span className="rounded bg-slate-800/90 px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-slate-200">
                        {p.primary_position ?? "—"}
                      </span>
                      {p.latest_minutes !== null && (
                        <span className="font-mono-num text-[10px] text-slate-500">
                          {p.latest_minutes}&apos;
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      {/* Main Analytics Workspace */}
      <main className="flex-1 overflow-x-hidden p-4 sm:p-6 lg:p-8">
        {error && (
          <div className="mb-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-200">
            {error}
          </div>
        )}

        {/* Player Identity Hero */}
        {profile && dashboard && (
          <header className="mb-6 rounded-2xl border border-slate-800/90 bg-gradient-to-br from-slate-900/90 via-[#0d1424] to-slate-950 p-5 shadow-xl">
            <div className="flex flex-col justify-between gap-4 xl:flex-row xl:items-center">
              <div className="flex items-start gap-4">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-slate-800/80 text-emerald-400 ring-1 ring-slate-700">
                  <User className="h-7 w-7" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-2xl font-extrabold tracking-tight text-white">
                      {profile.full_name}
                    </h2>
                    <span className="rounded-lg bg-emerald-500/15 px-2.5 py-0.5 font-mono-num text-xs font-bold text-emerald-300 ring-1 ring-emerald-500/30">
                      {dashboard.position_evaluated ?? "N/A"} — {dashboard.position_label ?? "Unknown"}
                    </span>
                    {profile.secondary_positions.length > 0 && (
                      <span className="rounded-lg bg-slate-800/90 px-2 py-0.5 text-[11px] text-slate-300">
                        Also: {profile.secondary_positions.join(", ")}
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-3 text-xs text-slate-400">
                    <span className="font-medium text-slate-200">{dashboard.team_name ?? profile.current_team}</span>
                    <span>•</span>
                    <span>{dashboard.competition_name}</span>
                    <span>•</span>
                    <span className="font-mono-num">{dashboard.season_label}</span>
                    <span>•</span>
                    <span className="text-emerald-400/90">Source: {dashboard.provenance.source}</span>
                  </div>
                </div>
              </div>

              {/* Season & Position Override Controls */}
              <div className="flex flex-wrap items-center gap-3">
                <label className="flex flex-col gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Season
                  <select
                    value={selectedSeason ?? ""}
                    onChange={(e) => setSelectedSeason(Number(e.target.value))}
                    className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-100 outline-none focus:border-emerald-500"
                  >
                    {seasonOptions.map((s) => (
                      <option key={s.season_year} value={s.season_year}>
                        {s.season_label} ({s.competition_name})
                      </option>
                    ))}
                  </select>
                </label>

                <label className="flex flex-col gap-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                  Evaluate As Position
                  <select
                    value={positionOverride}
                    onChange={(e) => setPositionOverride(e.target.value)}
                    className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-100 outline-none focus:border-emerald-500"
                  >
                    <option value="">Auto ({profile.primary_position ?? "Detected"})</option>
                    {ALL_POSITIONS.map((p) => (
                      <option key={p} value={p}>
                        {p} — {POSITION_LABELS[p]}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            {/* Primary Navigation Tabs */}
            <nav className="mt-5 flex flex-wrap gap-1.5 border-t border-slate-800/80 pt-4">
              {[
                { key: "overview" as TabKey, label: "Season Dashboard", icon: Trophy },
                { key: "shots" as TabKey, label: "Shotmap & Heatmaps", icon: Flame },
                { key: "events" as TabKey, label: "Position Action Map", icon: Layers },
                { key: "matches" as TabKey, label: "Match Log & Trends", icon: Activity },
                { key: "quality" as TabKey, label: "Data Quality & Provenance", icon: Database },
              ].map((tab) => {
                const Icon = tab.icon;
                const active = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    onClick={() => setActiveTab(tab.key)}
                    className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all ${
                      active
                        ? "bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/20"
                        : "bg-slate-900/80 text-slate-300 hover:bg-slate-800 hover:text-white"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </nav>
          </header>
        )}

        {loading && !dashboard && (
          <div className="rounded-2xl border border-slate-800 bg-slate-900/40 p-12 text-center text-sm text-slate-400">
            Loading validated player analytics...
          </div>
        )}

        {/* TAB 1: SEASON OVERVIEW & TOTALS */}
        {activeTab === "overview" && dashboard && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
              {/* Season Totals Card */}
              <section className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-5 xl:col-span-2">
                <div className="mb-4 flex items-center justify-between border-b border-slate-800 pb-3">
                  <h3 className="text-sm font-bold uppercase tracking-wider text-slate-100">
                    Season Totals
                  </h3>
                  <span className="font-mono-num text-xs text-slate-400">
                    {dashboard.season_totals.matches_played ?? 0} Matches •{" "}
                    {dashboard.season_totals.minutes_played ?? 0} Minutes
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {[
                    { label: "Goals", val: dashboard.season_totals.goals, accent: "text-emerald-400" },
                    { label: "Assists", val: dashboard.season_totals.assists, accent: "text-sky-400" },
                    { label: "Shots", val: dashboard.season_totals.shots },
                    { label: "Key Passes", val: dashboard.season_totals.key_passes },
                    {
                      label: "Total xG",
                      val: dashboard.season_totals.total_xg?.toFixed(2) ?? "N/A",
                    },
                    {
                      label: "Total xA",
                      val: dashboard.season_totals.total_xa?.toFixed(2) ?? "N/A",
                    },
                    {
                      label: "xG / Shot",
                      val: dashboard.season_totals.xg_per_shot?.toFixed(3) ?? "N/A",
                    },
                    {
                      label: "Goals − xG",
                      val:
                        dashboard.season_totals.goals_minus_xg !== null
                          ? `${dashboard.season_totals.goals_minus_xg > 0 ? "+" : ""}${dashboard.season_totals.goals_minus_xg.toFixed(2)}`
                          : "N/A",
                      accent:
                        (dashboard.season_totals.goals_minus_xg ?? 0) >= 0
                          ? "text-emerald-400"
                          : "text-rose-400",
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3.5"
                    >
                      <div className="text-[11px] text-slate-400">{item.label}</div>
                      <div className={`mt-1 font-mono-num text-2xl font-bold ${item.accent ?? "text-white"}`}>
                        {item.val ?? "N/A"}
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-4 flex flex-wrap gap-4 border-t border-slate-800/70 pt-3 font-mono-num text-xs text-slate-400">
                  <span>Goals/90: <strong className="text-slate-200">{dashboard.season_totals.goals_per_90?.toFixed(2) ?? "N/A"}</strong></span>
                  <span>Assists/90: <strong className="text-slate-200">{dashboard.season_totals.assists_per_90?.toFixed(2) ?? "N/A"}</strong></span>
                  <span>xG/90: <strong className="text-slate-200">{dashboard.season_totals.xg_per_90?.toFixed(2) ?? "N/A"}</strong></span>
                  <span>xA/90: <strong className="text-slate-200">{dashboard.season_totals.xa_per_90?.toFixed(2) ?? "N/A"}</strong></span>
                </div>
              </section>

              {/* Position-Adapted League Ranking Card */}
              <section className="flex flex-col justify-between rounded-2xl border border-emerald-500/20 bg-gradient-to-b from-emerald-500/10 via-slate-900/70 to-slate-950 p-5">
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-300">
                    <Trophy className="h-4 w-4" />
                    {dashboard.league_ranking.ranking_type}
                  </div>
                  <div className="mt-4 flex items-baseline gap-2">
                    <span className="font-mono-num text-5xl font-extrabold text-white">
                      {dashboard.league_ranking.rank !== null
                        ? `#${dashboard.league_ranking.rank}`
                        : "—"}
                    </span>
                    {dashboard.league_ranking.tied && (
                      <span className="rounded bg-emerald-500/20 px-2 py-0.5 text-xs font-semibold text-emerald-300">
                        Tied
                      </span>
                    )}
                    {dashboard.league_ranking.total_ranked_players > 0 && (
                      <span className="text-xs text-slate-400">
                        of {dashboard.league_ranking.total_ranked_players} players
                      </span>
                    )}
                  </div>
                  <div className="mt-4 space-y-1.5 text-xs">
                    <div className="flex justify-between text-slate-400">
                      <span>Player Metric ({dashboard.league_ranking.metric_key})</span>
                      <span className="font-mono-num font-semibold text-slate-100">
                        {dashboard.league_ranking.player_value ?? "N/A"}
                      </span>
                    </div>
                    <div className="flex justify-between text-slate-400">
                      <span>Leader</span>
                      <span className="font-medium text-slate-200">
                        {dashboard.league_ranking.leader_name ?? "—"}{" "}
                        {dashboard.league_ranking.leader_value !== null && (
                          <span className="font-mono-num text-emerald-400">
                            ({dashboard.league_ranking.leader_value})
                          </span>
                        )}
                      </span>
                    </div>
                  </div>
                </div>
                {dashboard.league_ranking.note && (
                  <p className="mt-4 border-t border-slate-800/80 pt-3 text-[11px] leading-relaxed text-slate-400">
                    {dashboard.league_ranking.note}
                  </p>
                )}
              </section>
            </div>

            {/* Position-Specific Profile */}
            <PositionMetricsGrid dashboard={dashboard} />

            {/* Quick Embedded Shotmap Preview */}
            {shotmap && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-300">
                    Season Shotmap Preview ({shotmap.total_shots} Shots • {shotmap.goals} Goals • {shotmap.total_xg.toFixed(2)} xG)
                  </h3>
                  <button
                    onClick={() => setActiveTab("shots")}
                    className="text-xs font-semibold text-emerald-400 hover:text-emerald-300"
                  >
                    Open Full Shotmap & Heatmaps →
                  </button>
                </div>
                <PitchCanvas mode="shotmap" shots={shotmap.shots} zoomHalf={true} />
              </div>
            )}
          </div>
        )}

        {/* TAB 2: INTERACTIVE SHOTMAP & 3-MODE SHOOTING HEATMAPS */}
        {activeTab === "shots" && (
          <div className="space-y-4">
            {/* Mode Switcher + Filters */}
            <div className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { key: "shotmap" as PitchSubMode, label: "Shotmap" },
                    { key: "frequency" as PitchSubMode, label: "Shot Frequency Heatmap" },
                    { key: "goals" as PitchSubMode, label: "Goal-Location Heatmap" },
                    { key: "xg" as PitchSubMode, label: "xG-Weighted Heatmap" },
                  ].map((m) => (
                    <button
                      key={m.key}
                      onClick={() => setPitchSubMode(m.key)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                        pitchSubMode === m.key
                          ? "bg-emerald-500 text-slate-950"
                          : "bg-slate-950 text-slate-300 hover:bg-slate-800"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <button
                  onClick={() => setZoomHalf(!zoomHalf)}
                  className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-slate-500"
                >
                  View: {zoomHalf ? "Attacking Half" : "Full Pitch"}
                </button>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-slate-800/80 pt-3 sm:grid-cols-4">
                <select
                  value={outcomeFilter}
                  onChange={(e) => setOutcomeFilter(e.target.value)}
                  disabled={pitchSubMode !== "shotmap"}
                  className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-200 disabled:opacity-40"
                >
                  <option value="">Outcome: All</option>
                  <option value="Goal">Goals Only</option>
                  <option value="Saved">Saved Shots</option>
                  <option value="Missed">Missed Shots</option>
                  <option value="Blocked">Blocked Shots</option>
                </select>

                <select
                  value={halfFilter}
                  onChange={(e) => setHalfFilter(e.target.value)}
                  className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-200"
                >
                  <option value="">Half: Both</option>
                  <option value="1st Half">1st Half</option>
                  <option value="2nd Half">2nd Half</option>
                </select>

                <select
                  value={venueFilter}
                  onChange={(e) => setVenueFilter(e.target.value)}
                  className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-200"
                >
                  <option value="">Venue: Home & Away</option>
                  <option value="Home">Home Only</option>
                  <option value="Away">Away Only</option>
                </select>

                <select
                  value={selectedMatchId ?? ""}
                  onChange={(e) => setSelectedMatchId(e.target.value ? Number(e.target.value) : null)}
                  className="rounded-xl border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs text-slate-200"
                >
                  <option value="">Match: Full Season</option>
                  {matches.map((m) => (
                    <option key={m.match_id} value={m.match_id}>
                      {m.match_date?.slice(0, 10)} vs {m.opponent_name} ({m.venue})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {shotmap && (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3">
                  <div className="text-[11px] text-slate-400">Filtered Shots</div>
                  <div className="font-mono-num text-xl font-bold text-white">{shotmap.total_shots}</div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3">
                  <div className="text-[11px] text-slate-400">Filtered Goals</div>
                  <div className="font-mono-num text-xl font-bold text-emerald-400">{shotmap.goals}</div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3">
                  <div className="text-[11px] text-slate-400">Filtered xG</div>
                  <div className="font-mono-num text-xl font-bold text-sky-400">{shotmap.total_xg.toFixed(2)}</div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-slate-900/50 p-3">
                  <div className="text-[11px] text-slate-400">Filtered xG / Shot</div>
                  <div className="font-mono-num text-xl font-bold text-slate-100">
                    {shotmap.xg_per_shot !== null ? shotmap.xg_per_shot.toFixed(3) : "N/A"}
                  </div>
                </div>
              </div>
            )}

            <PitchCanvas
              mode={pitchSubMode === "shotmap" ? "shotmap" : "heatmap"}
              shots={shotmap?.shots ?? []}
              heatmap={heatmap}
              zoomHalf={zoomHalf}
            />
          </div>
        )}

        {/* TAB 3: POSITION-SPECIFIC SPATIAL EVENTS MAP */}
        {activeTab === "events" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800/90 bg-slate-900/50 p-4">
              <div className="flex flex-wrap gap-1.5">
                {EVENT_FILTERS.map((ef) => (
                  <button
                    key={ef.key}
                    onClick={() => setEventTypeFilter(ef.key)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                      eventTypeFilter === ef.key
                        ? "bg-emerald-500 text-slate-950"
                        : "bg-slate-950 text-slate-300 hover:bg-slate-800"
                    }`}
                  >
                    {ef.label}
                  </button>
                ))}
              </div>
              <span className="font-mono-num text-xs text-slate-400">
                {eventsData?.total_events ?? 0} genuine coordinate events
              </span>
            </div>
            <PitchCanvas mode="events" events={eventsData?.events ?? []} zoomHalf={false} />
          </div>
        )}

        {/* TAB 4: MATCH LOGS & TRENDS */}
        {activeTab === "matches" && (
          <MatchLogTable
            matches={matches}
            selectedMatchId={selectedMatchId}
            onSelectMatch={(mid) => {
              setSelectedMatchId(mid);
              if (mid !== null) setActiveTab("shots");
            }}
          />
        )}

        {/* TAB 5: DATA QUALITY & PROVENANCE */}
        {activeTab === "quality" && dataQuality && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-5">
                <div className="mb-3 flex items-center gap-2 text-sm font-bold text-slate-100">
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                  Connected Data Providers
                </div>
                <div className="space-y-2.5 text-xs">
                  {Object.entries(dataQuality.provider_status).map(([provider, status]) => (
                    <div
                      key={provider}
                      className="flex items-start justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950/70 p-3"
                    >
                      <span className="font-mono-num font-semibold text-slate-200">{provider}</span>
                      <span className="text-right text-slate-400">{status}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-5">
                <div className="mb-3 text-sm font-bold text-slate-100">Automated Validation Health</div>
                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl bg-slate-950 p-3.5">
                    <div className="text-[11px] text-slate-400">Recent Fetches</div>
                    <div className="mt-1 font-mono-num text-2xl font-bold text-white">
                      {dataQuality.total_recent_fetches}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-950 p-3.5">
                    <div className="text-[11px] text-slate-400">Failed Fetches</div>
                    <div className="mt-1 font-mono-num text-2xl font-bold text-amber-400">
                      {dataQuality.failed_fetches}
                    </div>
                  </div>
                  <div className="rounded-xl bg-slate-950 p-3.5">
                    <div className="text-[11px] text-slate-400">Validation Errors</div>
                    <div className="mt-1 font-mono-num text-2xl font-bold text-emerald-400">
                      {dataQuality.validation_failures}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-slate-900/50">
              <div className="border-b border-slate-800 px-4 py-3 text-xs font-semibold uppercase tracking-wider text-slate-300">
                Recent Ingestion & Cache Audit Logs
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 bg-slate-950/70 text-[11px] text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Source</th>
                      <th className="px-4 py-2.5">Entity</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-right">Records</th>
                      <th className="px-3 py-2.5">Validated</th>
                      <th className="px-4 py-2.5">Fetched At (UTC)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {dataQuality.recent_logs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-800/30">
                        <td className="font-mono-num px-4 py-2.5 text-slate-200">{log.source}</td>
                        <td className="font-mono-num px-4 py-2.5 text-slate-400">
                          {log.entity_type} ({log.entity_key})
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                              log.status === "success"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-rose-500/15 text-rose-300"
                            }`}
                          >
                            {log.status}
                          </span>
                        </td>
                        <td className="font-mono-num px-3 py-2.5 text-right text-slate-300">
                          {log.records_ingested}
                        </td>
                        <td className="px-3 py-2.5 text-slate-300">
                          {log.validation_passed === true
                            ? "PASS"
                            : log.validation_passed === false
                              ? "FAIL"
                              : "—"}
                        </td>
                        <td className="font-mono-num px-4 py-2.5 text-slate-400">
                          {log.fetched_at ? log.fetched_at.replace("T", " ").slice(0, 19) : "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
