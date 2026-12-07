import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Search, SlidersHorizontal } from "lucide-react";
import { api } from "./api/client";
import { CommandPalette } from "./components/CommandPalette";
import { ComparePanel } from "./components/ComparePanel";
import { ExpectationsPanel } from "./components/ExpectationsPanel";
import { FinancialPanel } from "./components/FinancialPanel";
import { FormPeakPanel } from "./components/FormPeakPanel";
import { MatchLogTable } from "./components/MatchLogTable";
import { PitchCanvas } from "./components/PitchCanvas";
import { PositionMetricsGrid, ShotOutcomeBar } from "./components/PositionMetricsGrid";
import { ReportPanel } from "./components/ReportPanel";
import { ScoutingWorkspace } from "./components/ScoutingWorkspace";
import { TeamWorkspace } from "./components/TeamWorkspace";
import type {
  CanonicalPosition,
  DataQualityResponse,
  ExpectationsResponse,
  FinancialResponse,
  FormPeakResponse,
  MatchLogItem,
  PlayerEventsResponse,
  PlayerProfileResponse,
  PlayerReportResponse,
  PlayerSearchResult,
  PlayerSeasonDashboardResponse,
  ShootingHeatmapResponse,
  ShotmapResponse,
} from "./types/api";
import { POSITION_LABELS } from "./types/api";

type WorkspaceMode = "player" | "scouting" | "teams";
type TabKey =
  | "overview"
  | "shots"
  | "events"
  | "expectations"
  | "financial"
  | "form"
  | "compare"
  | "report"
  | "matches"
  | "quality";
type PitchSubMode = "shotmap" | "frequency" | "goals" | "xg";
type OverviewPitchMode = "shotmap" | "xg" | "events";

const ALL_POSITIONS: CanonicalPosition[] = ["GK", "CB", "FB", "CDM", "CM", "CAM", "W", "ST"];
const EVENT_FILTERS = [
  { key: "", label: "All" },
  { key: "Pass", label: "Key / Prog Passes" },
  { key: "ProgressiveCarry", label: "Prog Carries" },
  { key: "Tackle", label: "Tackles" },
  { key: "Interception", label: "Interceptions" },
  { key: "BallRecovery", label: "Recoveries" },
  { key: "Dribble", label: "Dribbles" },
  { key: "Goalkeeper", label: "GK Actions" },
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function getHeadlineMetrics(dashboard: PlayerSeasonDashboardResponse) {
  const pos = dashboard.position_evaluated;
  const st = dashboard.season_totals;
  const pm = dashboard.position_metrics;

  if (pos === "GK") {
    return [
      { label: "Clean Sheets", value: pm.clean_sheet ?? "N/A", accent: true },
      { label: "Saves", value: pm.gk_saves ?? "N/A" },
      {
        label: "Save %",
        value: typeof pm.gk_save_pct === "number" ? `${pm.gk_save_pct.toFixed(1)}%` : "N/A",
      },
      { label: "Conceded", value: pm.gk_goals_conceded ?? "N/A" },
    ];
  }
  if (pos === "CB") {
    return [
      { label: "Tackles", value: pm.tackles ?? "N/A", accent: true },
      { label: "Interceptions", value: pm.interceptions ?? "N/A" },
      { label: "Clearances", value: pm.clearances ?? "N/A" },
      {
        label: "Pass Acc",
        value: typeof pm.pass_accuracy_pct === "number" ? `${pm.pass_accuracy_pct.toFixed(1)}%` : "N/A",
      },
    ];
  }
  if (pos === "CDM" || pos === "CM" || pos === "FB") {
    return [
      { label: "Prog Passes", value: pm.progressive_passes ?? "N/A", accent: true },
      { label: "Prog Carries", value: pm.progressive_carries ?? "N/A" },
      { label: "Total xA", value: st.total_xa !== null ? st.total_xa.toFixed(2) : "N/A" },
      {
        label: "Pass Acc",
        value: typeof pm.pass_accuracy_pct === "number" ? `${pm.pass_accuracy_pct.toFixed(1)}%` : "N/A",
      },
    ];
  }
  const delta = st.goals_minus_xg;
  return [
    { label: "Goals", value: st.goals ?? "N/A", accent: true },
    { label: "Assists", value: st.assists ?? "N/A" },
    { label: "Expected (xG)", value: st.total_xg !== null ? st.total_xg.toFixed(2) : "N/A" },
    {
      label: "Goals − xG",
      value: delta !== null ? `${delta > 0 ? "+" : ""}${delta.toFixed(2)}` : "N/A",
      deltaSign: delta !== null ? (delta >= 0 ? "pos" : "neg") : undefined,
    },
  ];
}

export default function App() {
  const [workspace, setWorkspace] = useState<WorkspaceMode>("player");
  const [activeTab, setActiveTab] = useState<TabKey>("overview");
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Search & Roster state
  const [searchQuery, setSearchQuery] = useState("");
  const [posFilter, setPosFilter] = useState<string>("");
  const [players, setPlayers] = useState<PlayerSearchResult[]>([]);
  const [featuredRoster, setFeaturedRoster] = useState<PlayerSearchResult[]>([]);
  const [selectedPlayerId, setSelectedPlayerId] = useState<number | null>(null);

  // Player Profile & Season Context
  const [profile, setProfile] = useState<PlayerProfileResponse | null>(null);
  const [selectedSeason, setSelectedSeason] = useState<number | null>(null);
  const [positionOverride, setPositionOverride] = useState<string>("");

  // Core Data
  const [dashboard, setDashboard] = useState<PlayerSeasonDashboardResponse | null>(null);
  const [shotmap, setShotmap] = useState<ShotmapResponse | null>(null);
  const [heatmap, setHeatmap] = useState<ShootingHeatmapResponse | null>(null);
  const [matches, setMatches] = useState<MatchLogItem[]>([]);
  const [eventsData, setEventsData] = useState<PlayerEventsResponse | null>(null);
  const [dataQuality, setDataQuality] = useState<DataQualityResponse | null>(null);
  const [healthCounts, setHealthCounts] = useState<Record<string, number> | null>(null);

  // Phases 5–9 Analytical Data
  const [expectations, setExpectations] = useState<ExpectationsResponse | null>(null);
  const [financials, setFinancials] = useState<FinancialResponse | null>(null);
  const [syncingTM, setSyncingTM] = useState(false);
  const [formWindow, setFormWindow] = useState<number>(5);
  const [formPeak, setFormPeak] = useState<FormPeakResponse | null>(null);
  const [report, setReport] = useState<PlayerReportResponse | null>(null);
  const [loadingReport, setLoadingReport] = useState(false);

  // Spatial Controls
  const [overviewPitchMode, setOverviewPitchMode] = useState<OverviewPitchMode>("shotmap");
  const [pitchSubMode, setPitchSubMode] = useState<PitchSubMode>("shotmap");
  const [outcomeFilter, setOutcomeFilter] = useState<string>("");
  const [halfFilter, setHalfFilter] = useState<string>("");
  const [venueFilter, setVenueFilter] = useState<string>("");
  const [selectedMatchId, setSelectedMatchId] = useState<number | null>(null);
  const [zoomHalf, setZoomHalf] = useState<boolean>(true);
  const [eventTypeFilter, setEventTypeFilter] = useState<string>("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Global Cmd+K / Ctrl+K shortcut
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (e.key === "/" && !paletteOpen && document.activeElement?.tagName !== "INPUT") {
        e.preventDefault();
        setPaletteOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [paletteOpen]);

  // Initial health, data quality & cross-position spotlight roster
  useEffect(() => {
    api.health().then((h) => setHealthCounts(h.counts)).catch(() => {});
    api.getDataQuality().then(setDataQuality).catch(() => {});
    api
      .searchPlayers("", undefined, 60)
      .then((res) => {
        const sorted = [...res].sort((a, b) => (b.latest_minutes ?? 0) - (a.latest_minutes ?? 0));
        const picked: PlayerSearchResult[] = [];
        const seenPos = new Set<string>();
        for (const p of sorted) {
          const pos = p.primary_position ?? "";
          if (pos && !seenPos.has(pos) && picked.length < 7) {
            seenPos.add(pos);
            picked.push(p);
          }
        }
        setFeaturedRoster(picked.length ? picked : sorted.slice(0, 6));
        if (selectedPlayerId === null && sorted.length > 0) {
          const wirtz = sorted.find((p) => p.full_name.toLowerCase().includes("wirtz"));
          const initial =
            wirtz ??
            sorted.find((p) => (p.latest_goals ?? 0) >= 10 && (p.latest_minutes ?? 0) >= 1500) ??
            sorted[0];
          setSelectedPlayerId(initial.id);
        }
      })
      .catch((err) => setError(String(err)));
  }, []);

  // Live search for Command Palette
  useEffect(() => {
    const t = setTimeout(() => {
      api
        .searchPlayers(searchQuery, posFilter || undefined, 60)
        .then((res) => {
          const sorted = [...res].sort((a, b) => (b.latest_minutes ?? 0) - (a.latest_minutes ?? 0));
          setPlayers(sorted);
        })
        .catch(() => {});
    }, 120);
    return () => clearTimeout(t);
  }, [searchQuery, posFilter]);

  // Load selected player profile
  useEffect(() => {
    if (selectedPlayerId === null) return;
    setError(null);
    setPositionOverride("");
    setSelectedMatchId(null);
    setReport(null);
    api
      .getPlayerProfile(selectedPlayerId)
      .then((p) => {
        setProfile(p);
        // Prefer highest-minutes season so full-season league data loads first
        const bestSeason = [...p.available_seasons].sort(
          (a, b) => (b.minutes ?? 0) - (a.minutes ?? 0)
        )[0];
        setSelectedSeason(bestSeason ? bestSeason.season_year : null);
        if (p.primary_position === "GK" || p.primary_position === "CB" || p.primary_position === "CDM") {
          setOverviewPitchMode("events");
        } else {
          setOverviewPitchMode("shotmap");
        }
      })
      .catch((err) => setError(String(err)));
  }, [selectedPlayerId]);

  // Load season dashboard, expectations, financials & matches
  useEffect(() => {
    if (selectedPlayerId === null || selectedSeason === null) return;
    setLoading(true);
    setError(null);
    setReport(null);
    Promise.all([
      api.getSeasonDashboard(selectedPlayerId, selectedSeason, positionOverride || undefined),
      api.getMatches(selectedPlayerId, selectedSeason),
      api.getExpectations(selectedPlayerId, selectedSeason, positionOverride || undefined),
      api.getFinancials(selectedPlayerId, selectedSeason, positionOverride || undefined),
    ])
      .then(([dash, matchLogs, exp, fin]) => {
        setDashboard(dash);
        setMatches(matchLogs);
        setExpectations(exp);
        setFinancials(fin);
      })
      .catch((err) => setError(String(err)))
      .finally(() => setLoading(false));
  }, [selectedPlayerId, selectedSeason, positionOverride]);

  // Load Form & Career Peak
  useEffect(() => {
    if (selectedPlayerId === null || selectedSeason === null) return;
    api
      .getFormPeak(selectedPlayerId, selectedSeason, formWindow, positionOverride || undefined)
      .then(setFormPeak)
      .catch(() => {});
  }, [selectedPlayerId, selectedSeason, formWindow, positionOverride]);

  // Auto-generate Report when opening Report tab
  const loadReport = () => {
    if (selectedPlayerId === null || selectedSeason === null) return;
    setLoadingReport(true);
    api
      .generateReport(selectedPlayerId, selectedSeason, positionOverride || undefined)
      .then(setReport)
      .catch((err) => setError(String(err)))
      .finally(() => setLoadingReport(false));
  };

  useEffect(() => {
    if (activeTab === "report" && !report && selectedPlayerId !== null && selectedSeason !== null) {
      loadReport();
    }
  }, [activeTab, report, selectedPlayerId, selectedSeason]);

  // Load shots & KDE heatmap
  useEffect(() => {
    if (selectedPlayerId === null || selectedSeason === null) return;
    const hmMode =
      activeTab === "overview"
        ? "xg"
        : pitchSubMode === "shotmap"
          ? "frequency"
          : pitchSubMode;
    Promise.all([
      api.getShots(selectedPlayerId, selectedSeason, {
        outcome: activeTab === "shots" ? outcomeFilter || undefined : undefined,
        half: activeTab === "shots" ? halfFilter || undefined : undefined,
        venue: activeTab === "shots" ? venueFilter || undefined : undefined,
        match_id: selectedMatchId ?? undefined,
      }),
      api.getHeatmap(selectedPlayerId, selectedSeason, {
        mode: hmMode,
        half: activeTab === "shots" ? halfFilter || undefined : undefined,
        venue: activeTab === "shots" ? venueFilter || undefined : undefined,
        match_id: selectedMatchId ?? undefined,
      }),
    ])
      .then(([s, hm]) => {
        setShotmap(s);
        setHeatmap(hm);
      })
      .catch(() => {});
  }, [
    selectedPlayerId,
    selectedSeason,
    activeTab,
    pitchSubMode,
    outcomeFilter,
    halfFilter,
    venueFilter,
    selectedMatchId,
  ]);

  // Load spatial events
  useEffect(() => {
    if (selectedPlayerId === null || selectedSeason === null) return;
    api
      .getEvents(
        selectedPlayerId,
        selectedSeason,
        activeTab === "events" ? eventTypeFilter || undefined : undefined
      )
      .then(setEventsData)
      .catch(() => {});
  }, [selectedPlayerId, selectedSeason, activeTab, eventTypeFilter]);

  const handleSyncTransfermarkt = async (force = false) => {
    if (selectedPlayerId === null) return;
    setSyncingTM(true);
    setError(null);
    try {
      await api.syncFinancials(selectedPlayerId, force);
      const updated = await api.getFinancials(
        selectedPlayerId,
        selectedSeason ?? undefined,
        positionOverride || undefined
      );
      setFinancials(updated);
      setReport(null); // Invalidate cached report so it includes fresh financial data
      api.getDataQuality().then(setDataQuality).catch(() => {});
    } catch (err) {
      setError(String(err));
    } finally {
      setSyncingTM(false);
    }
  };

  const seasonOptions = useMemo(() => {
    if (!profile) return [];
    const seen = new Set<number>();
    return profile.available_seasons.filter((s) => {
      if (seen.has(s.season_year)) return false;
      seen.add(s.season_year);
      return true;
    });
  }, [profile]);

  const headlineMetrics = useMemo(
    () => (dashboard ? getHeadlineMetrics(dashboard) : []),
    [dashboard]
  );

  const leaderProgressPct = useMemo(() => {
    if (!dashboard?.league_ranking.leader_value || dashboard.league_ranking.player_value === null) {
      return 0;
    }
    return Math.max(
      4,
      Math.min(100, (dashboard.league_ranking.player_value / dashboard.league_ranking.leader_value) * 100)
    );
  }, [dashboard]);

  return (
    <div className="min-h-screen bg-[#09090b] text-[#f4f4f5]">
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        query={searchQuery}
        onQueryChange={setSearchQuery}
        posFilter={posFilter}
        onPosFilterChange={setPosFilter}
        players={players}
        selectedPlayerId={selectedPlayerId}
        onSelectPlayer={(id) => {
          setSelectedPlayerId(id);
          setWorkspace("player");
        }}
      />

      {/* Quiet Chrome Top Command Bar */}
      <header className="sticky top-0 z-30 border-b border-white/[0.08] bg-[#09090b]/85 backdrop-blur-md">
        <div className="mx-auto flex h-13 max-w-[1400px] items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex shrink-0 items-center gap-3">
            <span className="font-display text-sm font-bold tracking-[0.14em] text-zinc-100">
              PITCHSCOPE
            </span>
            <span className="hidden h-3.5 w-px bg-white/15 sm:inline-block" />
            {/* Top-Level Workspace Switcher */}
            <div className="inline-flex rounded-md border border-white/[0.09] bg-[#111114] p-0.5 text-[11px]">
              {(
                [
                  ["player", "Player"],
                  ["scouting", "Scouting & ML"],
                  ["teams", "Teams"],
                ] as Array<[WorkspaceMode, string]>
              ).map(([modeKey, label]) => (
                <button
                  key={modeKey}
                  onClick={() => setWorkspace(modeKey)}
                  className={`rounded px-2.5 py-1 font-medium transition-colors ${
                    workspace === modeKey
                      ? "bg-[#c6f432] text-zinc-950"
                      : "text-zinc-400 hover:text-zinc-100"
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <button
            onClick={() => setPaletteOpen(true)}
            className="flex w-full max-w-md items-center justify-between rounded-lg border border-white/[0.1] bg-[#111114] px-3 py-1.5 text-left text-xs text-zinc-400 transition-colors hover:border-white/20 hover:text-zinc-200"
          >
            <span className="flex items-center gap-2 truncate">
              <Search className="h-3.5 w-3.5 text-zinc-500" />
              <span>
                Search {healthCounts?.players ?? 800} players across Bundesliga & Euro 2024...
              </span>
            </span>
            <kbd className="hidden rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono-num text-[10px] text-zinc-500 sm:inline-block">
              ⌘K
            </kbd>
          </button>

          <div className="hidden shrink-0 items-center gap-2 md:flex">
            {seasonOptions.length > 0 && (
              <select
                value={selectedSeason ?? ""}
                onChange={(e) => setSelectedSeason(Number(e.target.value))}
                aria-label="Season selector"
                className="max-w-[155px] truncate rounded-md border border-white/[0.1] bg-[#111114] px-2.5 py-1 font-mono-num text-[11px] text-zinc-200 outline-none focus:border-white/30"
              >
                {seasonOptions.map((s) => (
                  <option key={s.season_year} value={s.season_year}>
                    {s.season_label} · {s.competition_name}
                  </option>
                ))}
              </select>
            )}
            <div className="flex shrink-0 items-center gap-1.5 rounded-md border border-white/[0.1] bg-[#111114] px-2 py-1">
              <SlidersHorizontal className="h-3 w-3 shrink-0 text-zinc-500" />
              <select
                value={positionOverride}
                onChange={(e) => setPositionOverride(e.target.value)}
                aria-label="Evaluate as position"
                className="max-w-[105px] truncate bg-transparent font-mono-num text-[11px] text-zinc-200 outline-none"
              >
                <option value="" className="bg-[#111114]">
                  Role: {dashboard?.position_evaluated ?? profile?.primary_position ?? "Auto"}
                </option>
                {ALL_POSITIONS.map((p) => (
                  <option key={p} value={p} className="bg-[#111114]">
                    {p} · {POSITION_LABELS[p]}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </header>

      {/* Cross-Position Quick Switch Rail (Player Workspace) */}
      {workspace === "player" && featuredRoster.length > 0 && (
        <div className="border-b border-white/[0.06] bg-[#0c0c0f]">
          <div className="mx-auto flex max-w-[1400px] items-center gap-1.5 overflow-x-auto px-4 py-2 [scrollbar-width:none] sm:px-6 [&::-webkit-scrollbar]:hidden">
            <span className="mr-1 shrink-0 font-mono-num text-[10px] uppercase tracking-wider text-zinc-600">
              Quick Switch
            </span>
            {featuredRoster.map((p) => {
              const active = p.id === selectedPlayerId;
              return (
                <button
                  key={p.id}
                  onClick={() => setSelectedPlayerId(p.id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs transition-colors ${
                    active
                      ? "bg-white/[0.1] font-medium text-white"
                      : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                  }`}
                >
                  <span
                    className={`font-mono-num text-[10px] ${
                      active ? "text-[#c6f432]" : "text-zinc-500"
                    }`}
                  >
                    {p.primary_position}
                  </span>
                  <span>{p.full_name}</span>
                </button>
              );
            })}
            <button
              onClick={() => setPaletteOpen(true)}
              className="ml-auto inline-flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-[11px] text-zinc-500 hover:text-zinc-200"
            >
              Browse all
              <ArrowUpRight className="h-3 w-3" />
            </button>
          </div>
        </div>
      )}

      {/* Main Editorial Workspace */}
      <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
        {workspace === "scouting" && (
          <ScoutingWorkspace
            onOpenPlayer={(pid) => {
              setSelectedPlayerId(pid);
              setWorkspace("player");
              setActiveTab("overview");
            }}
          />
        )}

        {workspace === "teams" && (
          <TeamWorkspace
            onOpenPlayer={(pid) => {
              setSelectedPlayerId(pid);
              setWorkspace("player");
              setActiveTab("overview");
            }}
          />
        )}

        {workspace === "player" && (
          <>
        {error && (
          <div className="mb-6 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            {error}
          </div>
        )}

        {/* Editorial Player Masthead */}
        {profile && dashboard && (
          <section className="mb-6 border-b border-white/[0.08]">
            <div className="flex flex-col justify-between gap-6 pb-6 lg:flex-row lg:items-end">
              <div className="flex items-start gap-4">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-white/[0.12] bg-[#141418] font-display text-lg font-bold tracking-tight text-zinc-100">
                  {getInitials(profile.full_name)}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono-num text-[11px] font-semibold uppercase tracking-widest text-[#c6f432]">
                      {dashboard.position_evaluated} · {dashboard.position_label}
                    </span>
                    {expectations && (
                      <span className="rounded border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono-num text-[10px] text-zinc-300">
                        {expectations.classification}
                        {expectations.composite_percentile !== null
                          ? ` · ${expectations.composite_percentile.toFixed(0)}th pct`
                          : ""}
                      </span>
                    )}
                    {formPeak && (
                      <span className="font-mono-num text-[10px] text-zinc-500">
                        Form: {formPeak.form.classification}
                      </span>
                    )}
                  </div>
                  <h1 className="font-display mt-1 text-3xl font-bold text-zinc-50 sm:text-4xl">
                    {profile.full_name}
                  </h1>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                    <span className="font-medium text-zinc-200">
                      {dashboard.team_name ?? profile.current_team}
                    </span>
                    <span className="text-zinc-600">·</span>
                    <span>{dashboard.competition_name}</span>
                    <span className="text-zinc-600">·</span>
                    <span className="font-mono-num">{dashboard.season_label}</span>
                    <span className="text-zinc-600">·</span>
                    <span className="font-mono-num text-zinc-500">
                      {dashboard.season_totals.matches_played ?? 0} apps ·{" "}
                      {dashboard.season_totals.minutes_played ?? 0}&apos;
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 divide-x divide-white/[0.08] border-y border-white/[0.08] py-3 sm:grid-cols-4 lg:border-y-0 lg:py-0">
                {headlineMetrics.map((m, idx) => (
                  <div key={m.label} className={`${idx === 0 ? "pr-5 lg:px-6" : "px-5 lg:px-6"}`}>
                    <div className="text-[11px] font-medium text-zinc-500">{m.label}</div>
                    <div
                      className={`font-display font-mono-num mt-0.5 text-2xl font-bold sm:text-3xl ${
                        m.accent
                          ? "text-[#c6f432]"
                          : m.deltaSign === "pos"
                            ? "text-[#c6f432]"
                            : m.deltaSign === "neg"
                              ? "text-[#fb7185]"
                              : "text-zinc-100"
                      }`}
                    >
                      {m.value}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Complete 10-View Editorial Underline Tab Bar */}
            <nav className="flex items-center gap-4 overflow-x-auto text-xs [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {[
                { key: "overview" as TabKey, label: "Overview" },
                { key: "shots" as TabKey, label: "Shotmap & Heatmaps" },
                { key: "events" as TabKey, label: "Spatial Events" },
                { key: "expectations" as TabKey, label: "Expectations" },
                { key: "financial" as TabKey, label: "Financial Value" },
                { key: "form" as TabKey, label: "Form & Peak" },
                { key: "compare" as TabKey, label: "Compare" },
                { key: "report" as TabKey, label: "Report" },
                { key: "matches" as TabKey, label: "Match Log" },
                { key: "quality" as TabKey, label: "Provenance" },
              ].map((tab) => {
                const active = activeTab === tab.key;
                return (
                  <button
                    key={tab.key}
                    onClick={() => setActiveTab(tab.key)}
                    className={`relative shrink-0 pb-3 pt-1 font-medium transition-colors ${
                      active ? "text-zinc-50" : "text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    {tab.label}
                    {active && (
                      <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#c6f432]" />
                    )}
                  </button>
                );
              })}
            </nav>
          </section>
        )}

        {loading && !dashboard && (
          <div className="py-20 text-center font-mono-num text-xs text-zinc-500">
            LOADING TELEMETRY...
          </div>
        )}

        {/* TAB 1: OVERVIEW */}
        {activeTab === "overview" && dashboard && (
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="space-y-4 xl:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#111114] p-0.5 text-xs">
                  {[
                    { key: "shotmap" as OverviewPitchMode, label: "Shotmap" },
                    { key: "xg" as OverviewPitchMode, label: "xG Density" },
                    { key: "events" as OverviewPitchMode, label: "Action Map" },
                  ].map((m) => (
                    <button
                      key={m.key}
                      onClick={() => setOverviewPitchMode(m.key)}
                      className={`rounded-md px-3 py-1 font-medium transition-colors ${
                        overviewPitchMode === m.key
                          ? "bg-white/[0.1] text-white"
                          : "text-zinc-500 hover:text-zinc-300"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                <button
                  onClick={() => setActiveTab(overviewPitchMode === "events" ? "events" : "shots")}
                  className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400 hover:text-zinc-100"
                >
                  Open full filters
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>

              <PitchCanvas
                mode={
                  overviewPitchMode === "events"
                    ? "events"
                    : overviewPitchMode === "xg"
                      ? "heatmap"
                      : "shotmap"
                }
                shots={shotmap?.shots ?? []}
                heatmap={heatmap}
                events={eventsData?.events ?? []}
                zoomHalf={overviewPitchMode !== "events"}
              />

              {shotmap && shotmap.shots.length > 0 && <ShotOutcomeBar shots={shotmap.shots} />}

              <div className="grid grid-cols-2 divide-x divide-white/[0.07] rounded-lg border border-white/[0.08] bg-[#111114] py-3 sm:grid-cols-4">
                {[
                  { label: "Shots", val: dashboard.season_totals.shots ?? "N/A" },
                  {
                    label: "xG / Shot",
                    val:
                      dashboard.season_totals.xg_per_shot !== null
                        ? dashboard.season_totals.xg_per_shot.toFixed(3)
                        : "N/A",
                  },
                  {
                    label: "xG / 90",
                    val:
                      dashboard.season_totals.xg_per_90 !== null
                        ? dashboard.season_totals.xg_per_90.toFixed(2)
                        : "N/A",
                  },
                  {
                    label: "xA / 90",
                    val:
                      dashboard.season_totals.xa_per_90 !== null
                        ? dashboard.season_totals.xa_per_90.toFixed(2)
                        : "N/A",
                  },
                ].map((item) => (
                  <div key={item.label} className="px-4">
                    <div className="text-[11px] text-zinc-500">{item.label}</div>
                    <div className="font-mono-num mt-0.5 text-lg font-semibold text-zinc-100">
                      {item.val}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-4 xl:col-span-5">
              <div className="rounded-lg border border-white/[0.08] bg-[#111114] p-5">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
                      {dashboard.league_ranking.ranking_type}
                    </div>
                    <div className="mt-2 flex items-baseline gap-2.5">
                      <span className="font-display text-5xl font-bold text-zinc-50">
                        {dashboard.league_ranking.rank !== null
                          ? `#${dashboard.league_ranking.rank}`
                          : "—"}
                      </span>
                      {dashboard.league_ranking.total_ranked_players > 0 && (
                        <span className="font-mono-num text-xs text-zinc-500">
                          / {dashboard.league_ranking.total_ranked_players} ranked
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="text-right font-mono-num">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                      {dashboard.league_ranking.metric_key}
                    </div>
                    <div className="mt-1 text-xl font-semibold text-[#c6f432]">
                      {dashboard.league_ranking.player_value ?? "—"}
                    </div>
                  </div>
                </div>

                {dashboard.league_ranking.leader_value !== null && (
                  <div className="mt-4">
                    <div className="mb-1.5 flex justify-between text-[11px] text-zinc-400">
                      <span>vs Leader: {dashboard.league_ranking.leader_name}</span>
                      <span className="font-mono-num text-zinc-300">
                        {dashboard.league_ranking.leader_value}
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                      <div
                        className="h-full rounded-full bg-[#c6f432]"
                        style={{ width: `${leaderProgressPct}%` }}
                      />
                    </div>
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-3">
                  <button
                    onClick={() => setActiveTab("expectations")}
                    className="inline-flex items-center gap-1 rounded border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] text-zinc-300 hover:border-white/25 hover:text-white"
                  >
                    Expectations & Radar
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                  <button
                    onClick={() => setActiveTab("report")}
                    className="inline-flex items-center gap-1 rounded border border-[#c6f432]/30 bg-[#c6f432]/10 px-2.5 py-1 text-[11px] font-medium text-[#c6f432] hover:bg-[#c6f432]/15"
                  >
                    Generate 7-Section Report
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <PositionMetricsGrid dashboard={dashboard} />
            </div>
          </div>
        )}

        {/* TAB 2: SHOTMAP & HEATMAPS */}
        {activeTab === "shots" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#111114] p-3">
              <div className="flex flex-wrap gap-1">
                {[
                  { key: "shotmap" as PitchSubMode, label: "Shotmap" },
                  { key: "frequency" as PitchSubMode, label: "Frequency Heatmap" },
                  { key: "goals" as PitchSubMode, label: "Goal Heatmap" },
                  { key: "xg" as PitchSubMode, label: "xG-Weighted Heatmap" },
                ].map((m) => (
                  <button
                    key={m.key}
                    onClick={() => setPitchSubMode(m.key)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      pitchSubMode === m.key
                        ? "bg-[#c6f432] text-zinc-950"
                        : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100"
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={outcomeFilter}
                  onChange={(e) => setOutcomeFilter(e.target.value)}
                  disabled={pitchSubMode !== "shotmap"}
                  className="rounded-md border border-white/[0.1] bg-[#09090b] px-2.5 py-1.5 text-xs text-zinc-200 disabled:opacity-35"
                >
                  <option value="">All Outcomes</option>
                  <option value="Goal">Goals</option>
                  <option value="Saved">Saved</option>
                  <option value="Missed">Missed</option>
                  <option value="Blocked">Blocked</option>
                </select>
                <select
                  value={halfFilter}
                  onChange={(e) => setHalfFilter(e.target.value)}
                  className="rounded-md border border-white/[0.1] bg-[#09090b] px-2.5 py-1.5 text-xs text-zinc-200"
                >
                  <option value="">Both Halves</option>
                  <option value="1st Half">1st Half</option>
                  <option value="2nd Half">2nd Half</option>
                </select>
                <select
                  value={venueFilter}
                  onChange={(e) => setVenueFilter(e.target.value)}
                  className="rounded-md border border-white/[0.1] bg-[#09090b] px-2.5 py-1.5 text-xs text-zinc-200"
                >
                  <option value="">Home & Away</option>
                  <option value="Home">Home</option>
                  <option value="Away">Away</option>
                </select>
                <select
                  value={selectedMatchId ?? ""}
                  onChange={(e) => setSelectedMatchId(e.target.value ? Number(e.target.value) : null)}
                  className="max-w-[200px] rounded-md border border-white/[0.1] bg-[#09090b] px-2.5 py-1.5 text-xs text-zinc-200"
                >
                  <option value="">Full Season</option>
                  {matches.map((m) => (
                    <option key={m.match_id} value={m.match_id}>
                      {m.match_date?.slice(0, 10)} vs {m.opponent_name}
                    </option>
                  ))}
                </select>
                <button
                  onClick={() => setZoomHalf(!zoomHalf)}
                  className="rounded-md border border-white/[0.1] bg-[#09090b] px-2.5 py-1.5 font-mono-num text-[11px] text-zinc-300 hover:border-white/25"
                >
                  {zoomHalf ? "Attacking 2/3" : "Full Pitch"}
                </button>
              </div>
            </div>

            {shotmap && (
              <div className="grid grid-cols-2 divide-x divide-white/[0.08] rounded-lg border border-white/[0.08] bg-[#111114] py-3 sm:grid-cols-4">
                <div className="px-4">
                  <div className="text-[11px] text-zinc-500">Filtered Shots</div>
                  <div className="font-mono-num text-xl font-semibold text-zinc-100">
                    {shotmap.total_shots}
                  </div>
                </div>
                <div className="px-4">
                  <div className="text-[11px] text-zinc-500">Goals</div>
                  <div className="font-mono-num text-xl font-semibold text-[#c6f432]">
                    {shotmap.goals}
                  </div>
                </div>
                <div className="px-4">
                  <div className="text-[11px] text-zinc-500">Total xG</div>
                  <div className="font-mono-num text-xl font-semibold text-[#38bdf8]">
                    {shotmap.total_xg.toFixed(2)}
                  </div>
                </div>
                <div className="px-4">
                  <div className="text-[11px] text-zinc-500">xG / Shot</div>
                  <div className="font-mono-num text-xl font-semibold text-zinc-100">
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

        {/* TAB 3: SPATIAL EVENTS */}
        {activeTab === "events" && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-white/[0.08] bg-[#111114] p-3">
              <div className="flex flex-wrap gap-1">
                {EVENT_FILTERS.map((ef) => (
                  <button
                    key={ef.key}
                    onClick={() => setEventTypeFilter(ef.key)}
                    className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      eventTypeFilter === ef.key
                        ? "bg-[#c6f432] text-zinc-950"
                        : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100"
                    }`}
                  >
                    {ef.label}
                  </button>
                ))}
              </div>
              <span className="font-mono-num text-xs text-zinc-400">
                {eventsData?.total_events ?? 0} verified events
              </span>
            </div>
            <PitchCanvas mode="events" events={eventsData?.events ?? []} zoomHalf={false} />
          </div>
        )}

        {/* TAB 4: EXPECTATIONS & PERCENTILES (PHASE 5) */}
        {activeTab === "expectations" && expectations && (
          <ExpectationsPanel data={expectations} />
        )}

        {/* TAB 5: FINANCIAL VALUE (PHASE 6) */}
        {activeTab === "financial" && (
          <FinancialPanel
            data={financials}
            syncing={syncingTM}
            onSyncTransfermarkt={handleSyncTransfermarkt}
          />
        )}

        {/* TAB 6: FORM & CAREER PEAK (PHASE 7) */}
        {activeTab === "form" && (
          <FormPeakPanel
            data={formPeak}
            windowSize={formWindow}
            onWindowChange={setFormWindow}
            onSelectSeason={(yr) => {
              setSelectedSeason(yr);
              setActiveTab("overview");
            }}
          />
        )}

        {/* TAB 7: PLAYER COMPARISON (PHASE 8) */}
        {activeTab === "compare" && selectedPlayerId !== null && (
          <ComparePanel
            primaryPlayerId={selectedPlayerId}
            primaryPosition={dashboard?.position_evaluated ?? profile?.primary_position ?? null}
          />
        )}

        {/* TAB 8: 7-SECTION AI EVALUATION REPORT (PHASE 9) */}
        {activeTab === "report" && (
          <ReportPanel report={report} loading={loadingReport} onRegenerate={loadReport} />
        )}

        {/* TAB 9: MATCH LOG */}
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

        {/* TAB 10: DATA PROVENANCE */}
        {activeTab === "quality" && dataQuality && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-lg border border-white/[0.08] bg-[#111114]">
                <div className="border-b border-white/[0.07] px-4 py-3 text-xs font-semibold uppercase tracking-wider text-zinc-200">
                  Data Providers
                </div>
                <div className="divide-y divide-white/[0.06] text-xs">
                  {Object.entries(dataQuality.provider_status).map(([provider, status]) => (
                    <div key={provider} className="flex items-start justify-between gap-4 px-4 py-3">
                      <span className="font-mono-num font-medium text-zinc-200">{provider}</span>
                      <span className="text-right text-zinc-400">{status}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-lg border border-white/[0.08] bg-[#111114]">
                <div className="border-b border-white/[0.07] px-4 py-3 text-xs font-semibold uppercase tracking-wider text-zinc-200">
                  Validation Audit Summary
                </div>
                <div className="grid grid-cols-3 divide-x divide-white/[0.07] py-6">
                  <div className="px-4">
                    <div className="text-[11px] text-zinc-500">Recent Syncs</div>
                    <div className="font-display font-mono-num mt-1 text-3xl font-bold text-zinc-100">
                      {dataQuality.total_recent_fetches}
                    </div>
                  </div>
                  <div className="px-4">
                    <div className="text-[11px] text-zinc-500">Failed Fetches</div>
                    <div className="font-display font-mono-num mt-1 text-3xl font-bold text-zinc-300">
                      {dataQuality.failed_fetches}
                    </div>
                  </div>
                  <div className="px-4">
                    <div className="text-[11px] text-zinc-500">Validation Flags</div>
                    <div className="font-display font-mono-num mt-1 text-3xl font-bold text-[#c6f432]">
                      {dataQuality.validation_failures}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="overflow-hidden rounded-lg border border-white/[0.08] bg-[#111114]">
              <div className="border-b border-white/[0.07] px-4 py-3 text-xs font-semibold uppercase tracking-wider text-zinc-200">
                Ingestion & Freshness Ledger
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/[0.07] bg-[#0d0d10] font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
                    <tr>
                      <th className="px-4 py-2.5">Source</th>
                      <th className="px-4 py-2.5">Scope</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-right">Records</th>
                      <th className="px-3 py-2.5">Validation</th>
                      <th className="px-4 py-2.5">UTC Timestamp</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {dataQuality.recent_logs.map((log) => (
                      <tr key={log.id} className="hover:bg-white/[0.02]">
                        <td className="font-mono-num px-4 py-2.5 text-zinc-200">{log.source}</td>
                        <td className="font-mono-num px-4 py-2.5 text-zinc-400">
                          {log.entity_type} · {log.entity_key}
                        </td>
                        <td className="px-3 py-2.5 font-mono-num text-[11px]">
                          <span
                            className={
                              log.status === "success" ? "text-[#c6f432]" : "text-[#fb7185]"
                            }
                          >
                            {log.status.toUpperCase()}
                          </span>
                        </td>
                        <td className="font-mono-num px-3 py-2.5 text-right text-zinc-300">
                          {log.records_ingested}
                        </td>
                        <td className="font-mono-num px-3 py-2.5 text-zinc-400">
                          {log.validation_passed === true
                            ? "PASS"
                            : log.validation_passed === false
                              ? "REVIEW"
                              : "—"}
                        </td>
                        <td className="font-mono-num px-4 py-2.5 text-zinc-500">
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
          </>
        )}
      </main>
    </div>
  );
}
