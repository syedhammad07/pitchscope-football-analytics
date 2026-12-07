import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, Bookmark, Check, Download, Link2, Search, SlidersHorizontal } from "lucide-react";
import { api } from "./api/client";
import { CommandPalette } from "./components/CommandPalette";
import { ComparePanel } from "./components/ComparePanel";
import { ExpectationsPanel } from "./components/ExpectationsPanel";
import { FinancialPanel } from "./components/FinancialPanel";
import { FormPeakPanel } from "./components/FormPeakPanel";
import { MatchLogTable } from "./components/MatchLogTable";
import { MatchStoryModal } from "./components/MatchStoryModal";
import { PassSonarWidget } from "./components/PassSonarWidget";
import { PitchCanvas } from "./components/PitchCanvas";
import { PositionMetricsGrid, ShotOutcomeBar } from "./components/PositionMetricsGrid";
import { ScoutingCardModal } from "./components/ScoutingCardModal";
import { WatchlistDrawer } from "./components/WatchlistDrawer";
import {
  COMPETITION_ORDER,
  applyCompetitionThemeToRoot,
  resolveCompetitionTheme,
} from "./theme/competitionThemes";
import type {
  CanonicalPosition,
  ContextAdjustedResponse,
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
  SyncedCompetitionItem,
  TacticalProfileResponse,
  WatchlistItem,
} from "./types/api";
import { POSITION_LABELS } from "./types/api";
import { ordinal } from "./utils/format";

const BestXIWorkspace = lazy(() =>
  import("./components/BestXIWorkspace").then((m) => ({ default: m.BestXIWorkspace }))
);
const ContextAdjustedPanel = lazy(() =>
  import("./components/ContextAdjustedPanel").then((m) => ({ default: m.ContextAdjustedPanel }))
);
const ReportPanel = lazy(() =>
  import("./components/ReportPanel").then((m) => ({ default: m.ReportPanel }))
);
const ScoutingWorkspace = lazy(() =>
  import("./components/ScoutingWorkspace").then((m) => ({ default: m.ScoutingWorkspace }))
);
const TeamWorkspace = lazy(() =>
  import("./components/TeamWorkspace").then((m) => ({ default: m.TeamWorkspace }))
);

type WorkspaceMode = "player" | "bestxi" | "scouting" | "teams";
type TabKey =
  | "overview"
  | "shots"
  | "events"
  | "context"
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

const VALID_WORKSPACES: WorkspaceMode[] = ["player", "bestxi", "scouting", "teams"];
const VALID_TABS: TabKey[] = [
  "overview",
  "shots",
  "events",
  "context",
  "expectations",
  "financial",
  "form",
  "compare",
  "report",
  "matches",
  "quality",
];

function readInitialUrlState() {
  const sp = new URLSearchParams(window.location.search);
  const ws = sp.get("workspace") as WorkspaceMode | null;
  const tab = sp.get("tab") as TabKey | null;
  const player = sp.get("player");
  const season = sp.get("season");
  const comp = sp.get("comp") || "";
  const league = sp.get("league") || "";
  return {
    workspace: ws && VALID_WORKSPACES.includes(ws) ? ws : ("player" as WorkspaceMode),
    tab: tab && VALID_TABS.includes(tab) ? tab : ("overview" as TabKey),
    playerId: player && !Number.isNaN(Number(player)) ? Number(player) : null,
    seasonYear: season && !Number.isNaN(Number(season)) ? Number(season) : null,
    compCode: comp,
    leagueFilter: league,
  };
}

export default function App() {
  const initialUrl = useRef(readInitialUrlState());
  const [workspace, setWorkspace] = useState<WorkspaceMode>(initialUrl.current.workspace);
  const [activeTab, setActiveTab] = useState<TabKey>(initialUrl.current.tab);
  const [paletteOpen, setPaletteOpen] = useState(false);

  // Synced Competitions & Active League/Tournament Filter
  const [competitions, setCompetitions] = useState<SyncedCompetitionItem[]>([]);
  const [leagueFilter, setLeagueFilter] = useState<string>(initialUrl.current.leagueFilter);
  const [teamThemeComp, setTeamThemeComp] = useState<{ code: string; name: string } | null>(null);

  // Search & Roster state
  const [searchQuery, setSearchQuery] = useState("");
  const [posFilter, setPosFilter] = useState<string>("");
  const [players, setPlayers] = useState<PlayerSearchResult[]>([]);
  const [featuredRoster, setFeaturedRoster] = useState<PlayerSearchResult[]>([]);
  const [selectedPlayerId, setSelectedPlayerId] = useState<number | null>(
    initialUrl.current.playerId
  );
  const [preferredCompCode, setPreferredCompCode] = useState<string | null>(
    initialUrl.current.compCode || initialUrl.current.leagueFilter || null
  );
  const preferredSeasonRef = useRef<number | null>(initialUrl.current.seasonYear);
  const [copiedLink, setCopiedLink] = useState(false);

  // Player Profile & Season/Competition Context
  const [profile, setProfile] = useState<PlayerProfileResponse | null>(null);
  const [selectedSeason, setSelectedSeason] = useState<number | null>(null);
  const [selectedCompCode, setSelectedCompCode] = useState<string>("");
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

  // Tactical Intelligence, Context-Adjusted (PAdj), Watchlist & Broadcast Export state
  const [tacticalProfile, setTacticalProfile] = useState<TacticalProfileResponse | null>(null);
  const [contextAdjusted, setContextAdjusted] = useState<ContextAdjustedResponse | null>(null);
  const [loadingContext, setLoadingContext] = useState(false);
  const [storyMatchId, setStoryMatchId] = useState<number | null>(null);
  const [watchlist, setWatchlist] = useState<WatchlistItem[]>([]);
  const [watchlistOpen, setWatchlistOpen] = useState(false);
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [compareSeedIds, setCompareSeedIds] = useState<number[] | undefined>(undefined);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Compute live broadcast theme from current workspace, league filter, player competition, or team
  const activeTheme = useMemo(() => {
    if (workspace === "scouting" || workspace === "bestxi") {
      return resolveCompetitionTheme(leagueFilter || null);
    }
    if (workspace === "teams") {
      return resolveCompetitionTheme(
        teamThemeComp?.code || leagueFilter || null,
        teamThemeComp?.name || null
      );
    }
    return resolveCompetitionTheme(
      selectedCompCode || dashboard?.competition_code || leagueFilter || null,
      dashboard?.competition_name || null
    );
  }, [workspace, leagueFilter, teamThemeComp, selectedCompCode, dashboard]);

  useEffect(() => {
    applyCompetitionThemeToRoot(activeTheme);
  }, [activeTheme]);

  // Shareable Deep-Link URL synchronization
  useEffect(() => {
    const sp = new URLSearchParams();
    if (workspace !== "player") sp.set("workspace", workspace);
    if (leagueFilter) sp.set("league", leagueFilter);
    if (workspace === "player" && selectedPlayerId !== null) {
      sp.set("player", String(selectedPlayerId));
      if (selectedSeason !== null) sp.set("season", String(selectedSeason));
      if (selectedCompCode) sp.set("comp", selectedCompCode);
      if (activeTab !== "overview") sp.set("tab", activeTab);
    }
    const qs = sp.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);
  }, [workspace, activeTab, selectedPlayerId, selectedSeason, selectedCompCode, leagueFilter]);

  const handleCopyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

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

  // Initial metadata load
  useEffect(() => {
    api.health().then((h) => setHealthCounts(h.counts)).catch(() => {});
    api.getDataQuality().then(setDataQuality).catch(() => {});
    api.listWatchlist().then(setWatchlist).catch(() => {});
    api
      .listCompetitions()
      .then((list) => {
        const sorted = [...list].sort((a, b) => {
          const ia = COMPETITION_ORDER.indexOf(a.code);
          const ib = COMPETITION_ORDER.indexOf(b.code);
          return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
        });
        setCompetitions(sorted);
      })
      .catch(() => {});
  }, []);

  // Load featured Quick Switch players for the active league filter (or cross-league flagship stars)
  useEffect(() => {
    api
      .searchPlayers("", undefined, 60, leagueFilter || undefined)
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
        setFeaturedRoster(picked.length ? picked : sorted.slice(0, 7));

        if (selectedPlayerId === null && sorted.length > 0) {
          const wirtz = sorted.find((p) => p.full_name.toLowerCase().includes("wirtz"));
          const initial = wirtz ?? sorted[0];
          setSelectedPlayerId(initial.id);
          setPreferredCompCode(leagueFilter || initial.latest_competition_code);
        }
      })
      .catch((err) => setError(String(err)));
  }, [leagueFilter]);

  // Clicking a league/tournament in the top Broadcast Competition Bar
  const handleSelectBroadcastCompetition = async (compCode: string) => {
    setLeagueFilter(compCode);
    if (workspace === "player" && compCode) {
      try {
        const list = await api.searchPlayers("", undefined, 40, compCode);
        if (list.length > 0) {
          const sorted = [...list].sort((a, b) => {
            const scoreA = (a.latest_goals ?? 0) * 180 + (a.latest_minutes ?? 0);
            const scoreB = (b.latest_goals ?? 0) * 180 + (b.latest_minutes ?? 0);
            return scoreB - scoreA;
          });
          setPreferredCompCode(compCode);
          setSelectedPlayerId(sorted[0].id);
        }
      } catch {
        // Ignore transient errors
      }
    }
  };

  // Live search for Command Palette
  useEffect(() => {
    const t = setTimeout(() => {
      api
        .searchPlayers(searchQuery, posFilter || undefined, 60, leagueFilter || undefined)
        .then((res) => {
          const sorted = [...res].sort((a, b) => (b.latest_minutes ?? 0) - (a.latest_minutes ?? 0));
          setPlayers(sorted);
        })
        .catch(() => {});
    }, 120);
    return () => clearTimeout(t);
  }, [searchQuery, posFilter, leagueFilter]);

  // Load selected player profile
  useEffect(() => {
    if (selectedPlayerId === null) return;
    setError(null);
    setPositionOverride("");
    setSelectedMatchId(null);
    setSelectedSeason(null);
    setSelectedCompCode("");
    setReport(null);
    api
      .getPlayerProfile(selectedPlayerId)
      .then((p) => {
        setProfile(p);
        const matchingUrlSeason =
          preferredSeasonRef.current !== null && p.id === initialUrl.current.playerId
            ? p.available_seasons.find(
                (s) =>
                  s.season_year === preferredSeasonRef.current &&
                  (!preferredCompCode || s.competition_code === preferredCompCode)
              )
            : undefined;
        const matchingPref = preferredCompCode
          ? p.available_seasons.find((s) => s.competition_code === preferredCompCode)
          : undefined;
        const bestSeason =
          matchingUrlSeason ??
          matchingPref ??
          [...p.available_seasons].sort((a, b) => (b.minutes ?? 0) - (a.minutes ?? 0))[0];
        setSelectedSeason(bestSeason ? bestSeason.season_year : null);
        setSelectedCompCode(bestSeason ? bestSeason.competition_code : "");
        const evalPos = bestSeason?.canonical_position ?? p.primary_position;
        if (evalPos === "GK" || evalPos === "CB" || evalPos === "CDM") {
          setOverviewPitchMode("events");
        } else {
          setOverviewPitchMode("shotmap");
        }
      })
      .catch((err) => setError(String(err)));
  }, [selectedPlayerId, preferredCompCode]);

  // Load season dashboard, expectations, financials & matches (guarded so player & season never mismatch)
  useEffect(() => {
    if (
      selectedPlayerId === null ||
      selectedSeason === null ||
      !profile ||
      profile.id !== selectedPlayerId
    ) {
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    setReport(null);
    Promise.all([
      api.getSeasonDashboard(
        selectedPlayerId,
        selectedSeason,
        positionOverride || undefined,
        undefined,
        selectedCompCode || undefined
      ),
      api.getMatches(selectedPlayerId, selectedSeason),
      api.getExpectations(
        selectedPlayerId,
        selectedSeason,
        positionOverride || undefined,
        selectedCompCode || undefined
      ),
      api.getFinancials(selectedPlayerId, selectedSeason, positionOverride || undefined),
    ])
      .then(([dash, matchLogs, exp, fin]) => {
        if (cancelled) return;
        setDashboard(dash);
        setMatches(matchLogs);
        setExpectations(exp);
        setFinancials(fin);
      })
      .catch((err) => {
        if (!cancelled) setError(String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPlayerId, profile, selectedSeason, selectedCompCode, positionOverride]);

  // Load Form & Career Peak
  useEffect(() => {
    if (
      selectedPlayerId === null ||
      selectedSeason === null ||
      !profile ||
      profile.id !== selectedPlayerId
    ) {
      return;
    }
    let cancelled = false;
    api
      .getFormPeak(selectedPlayerId, selectedSeason, formWindow, positionOverride || undefined)
      .then((res) => {
        if (!cancelled) setFormPeak(res);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedPlayerId, profile, selectedSeason, formWindow, positionOverride]);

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
    if (
      selectedPlayerId === null ||
      selectedSeason === null ||
      !profile ||
      profile.id !== selectedPlayerId
    ) {
      return;
    }
    let cancelled = false;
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
        if (cancelled) return;
        setShotmap(s);
        setHeatmap(hm);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    selectedPlayerId,
    profile,
    selectedSeason,
    activeTab,
    pitchSubMode,
    outcomeFilter,
    halfFilter,
    venueFilter,
    selectedMatchId,
  ]);

  // Load spatial events & tactical Pass Sonar profile
  useEffect(() => {
    if (
      selectedPlayerId === null ||
      selectedSeason === null ||
      !profile ||
      profile.id !== selectedPlayerId
    ) {
      return;
    }
    let cancelled = false;
    api
      .getEvents(
        selectedPlayerId,
        selectedSeason,
        activeTab === "events" ? eventTypeFilter || undefined : undefined
      )
      .then((res) => {
        if (!cancelled) setEventsData(res);
      })
      .catch(() => {});
    api
      .getTacticalProfile(selectedPlayerId, selectedSeason)
      .then((res) => {
        if (!cancelled) setTacticalProfile(res);
      })
      .catch(() => {
        if (!cancelled) setTacticalProfile(null);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPlayerId, profile, selectedSeason, activeTab, eventTypeFilter]);

  // Load Possession-Adjusted (PAdj) & Game-State Context when viewing Context tab
  useEffect(() => {
    if (
      activeTab !== "context" ||
      selectedPlayerId === null ||
      selectedSeason === null ||
      !profile ||
      profile.id !== selectedPlayerId
    ) {
      return;
    }
    let cancelled = false;
    setLoadingContext(true);
    api
      .getContextAdjusted(selectedPlayerId, selectedSeason, selectedCompCode || undefined)
      .then((res) => {
        if (!cancelled) setContextAdjusted(res);
      })
      .catch(() => {
        if (!cancelled) setContextAdjusted(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingContext(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTab, selectedPlayerId, profile, selectedSeason, selectedCompCode]);

  const isPlayerBookmarked = useMemo(
    () =>
      selectedPlayerId !== null && watchlist.some((item) => item.player_id === selectedPlayerId),
    [watchlist, selectedPlayerId]
  );

  const handleToggleWatchlist = async () => {
    if (selectedPlayerId === null) return;
    try {
      if (isPlayerBookmarked) {
        await api.removeFromWatchlist(selectedPlayerId);
      } else {
        await api.addToWatchlist({
          player_id: selectedPlayerId,
          tag: "Priority Target",
          competition_code: selectedCompCode || dashboard?.competition_code || undefined,
        });
      }
      const fresh = await api.listWatchlist();
      setWatchlist(fresh);
    } catch (err) {
      setError(String(err));
    }
  };

  const handleUpdateWatchlistItem = async (playerId: number, tag: string, note: string) => {
    await api.addToWatchlist({ player_id: playerId, tag, note });
    const fresh = await api.listWatchlist();
    setWatchlist(fresh);
  };

  const handleRemoveWatchlistItem = async (playerId: number) => {
    await api.removeFromWatchlist(playerId);
    const fresh = await api.listWatchlist();
    setWatchlist(fresh);
  };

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
      setReport(null);
      api.getDataQuality().then(setDataQuality).catch(() => {});
    } catch (err) {
      setError(String(err));
    } finally {
      setSyncingTM(false);
    }
  };

  const seasonOptions = useMemo(() => {
    if (!profile) return [];
    const seen = new Set<string>();
    return profile.available_seasons.filter((s) => {
      const k = `${s.season_year}::${s.competition_code}`;
      if (seen.has(k)) return false;
      seen.add(k);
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
    <div className="theme-canvas min-h-screen text-[#f4f4f5]">
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        query={searchQuery}
        onQueryChange={setSearchQuery}
        posFilter={posFilter}
        onPosFilterChange={setPosFilter}
        leagueFilter={leagueFilter}
        onLeagueFilterChange={setLeagueFilter}
        competitions={competitions}
        players={players}
        selectedPlayerId={selectedPlayerId}
        onSelectPlayer={(id, compCode) => {
          setPreferredCompCode(compCode ?? null);
          setSelectedPlayerId(id);
          setWorkspace("player");
        }}
      />

      <WatchlistDrawer
        open={watchlistOpen}
        onClose={() => setWatchlistOpen(false)}
        items={watchlist}
        onRemove={handleRemoveWatchlistItem}
        onUpdate={handleUpdateWatchlistItem}
        onOpenPlayer={(pid, compCode) => {
          setPreferredCompCode(compCode ?? null);
          setSelectedPlayerId(pid);
          setWorkspace("player");
          setActiveTab("overview");
        }}
        onComparePlayers={(ids) => {
          if (ids.length >= 2) {
            setCompareSeedIds(ids);
            setSelectedPlayerId(ids[0]);
            setWorkspace("player");
            setActiveTab("compare");
          }
        }}
      />

      <MatchStoryModal
        matchId={storyMatchId}
        onClose={() => setStoryMatchId(null)}
        onOpenPlayer={(pid) => {
          setPreferredCompCode(null);
          setSelectedPlayerId(pid);
          setWorkspace("player");
          setActiveTab("overview");
        }}
        theme={activeTheme}
      />

      {profile && dashboard && (
        <ScoutingCardModal
          open={cardModalOpen}
          onClose={() => setCardModalOpen(false)}
          profile={profile}
          dashboard={dashboard}
          expectations={expectations}
          shots={shotmap?.shots ?? []}
          theme={activeTheme}
        />
      )}

      {/* Quiet Chrome Top Command Bar (responsive down to < 900px) */}
      <header className="theme-header sticky top-0 z-30 border-b border-[var(--theme-border)] bg-[var(--theme-canvas)]/90 backdrop-blur-md transition-colors duration-300">
        <div className="mx-auto flex h-13 max-w-[1400px] items-center justify-between gap-2 px-3 sm:gap-3 sm:px-6">
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <div className="flex items-center gap-2">
              <span
                className="h-2 w-2 rounded-full transition-colors duration-300"
                style={{ backgroundColor: activeTheme.pitchAccent ?? activeTheme.accent }}
              />
              <span className="font-display text-xs font-bold tracking-[0.14em] text-zinc-100 sm:text-sm">
                PITCHSCOPE
              </span>
            </div>
            <span className="hidden h-3.5 w-px bg-white/15 md:inline-block" />
            <div className="theme-header-pill-group inline-flex rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface)] p-0.5 text-[11px]">
              {(
                [
                  ["player", "Player"],
                  ["bestxi", "Best XI"],
                  ["scouting", "Scouting & ML"],
                  ["teams", "Teams"],
                ] as Array<[WorkspaceMode, string]>
              ).map(([modeKey, label]) => (
                <button
                  key={modeKey}
                  onClick={() => setWorkspace(modeKey)}
                  className={`whitespace-nowrap rounded px-2 py-1 font-medium transition-colors sm:px-2.5 ${
                    workspace === modeKey
                      ? "theme-accent-bg"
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
            className="theme-header-control flex min-w-0 flex-1 max-w-sm items-center justify-between rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] px-2.5 py-1.5 text-left text-xs text-zinc-400 transition-colors hover:border-white/25 hover:text-zinc-200 sm:px-3"
          >
            <span className="flex min-w-0 items-center gap-2 truncate">
              <Search className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
              <span className="truncate">
                Search {healthCounts?.players ?? 3000} players...
              </span>
            </span>
            <kbd className="ml-2 hidden shrink-0 rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono-num text-[10px] text-zinc-500 sm:inline-block">
              ⌘K
            </kbd>
          </button>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            {workspace === "player" && (
              <div className="hidden shrink-0 items-center gap-2 xl:flex">
                {seasonOptions.length > 0 && (
                  <select
                    value={`${selectedSeason ?? ""}::${selectedCompCode}`}
                    onChange={(e) => {
                      const [yr, comp] = e.target.value.split("::");
                      setSelectedSeason(Number(yr));
                      setSelectedCompCode(comp || "");
                    }}
                    aria-label="Season selector"
                    className="theme-header-control max-w-[175px] truncate rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface)] px-2.5 py-1 font-mono-num text-[11px] text-zinc-200 outline-none focus:border-white/30"
                  >
                    {seasonOptions.map((s) => (
                      <option
                        key={`${s.season_year}::${s.competition_code}`}
                        value={`${s.season_year}::${s.competition_code}`}
                        className="bg-[#111114]"
                      >
                        {s.season_label} · {s.competition_name}
                      </option>
                    ))}
                  </select>
                )}
                <div className="theme-header-control flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface)] px-2 py-1">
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
            )}

            <button
              onClick={() => setWatchlistOpen(true)}
              aria-label="Open scouting watchlist"
              className="theme-header-control inline-flex shrink-0 items-center gap-1.5 rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface)] px-2.5 py-1.5 text-xs font-medium text-zinc-200 transition-colors hover:border-white/25 hover:text-white"
            >
              <Bookmark
                className="h-3.5 w-3.5"
                style={{ color: activeTheme.pitchAccent ?? activeTheme.accent }}
              />
              <span className="hidden lg:inline">Watchlist</span>
              {watchlist.length > 0 && (
                <span
                  className="rounded px-1.5 py-0.2 font-mono-num text-[10px] font-bold"
                  style={{
                    backgroundColor: activeTheme.pitchAccent ?? activeTheme.accent,
                    color: activeTheme.mode === "light" ? "#37003c" : activeTheme.accentInk,
                  }}
                >
                  {watchlist.length}
                </span>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Broadcast Competition & Tournament Theme Switcher Bar */}
      {competitions.length > 0 && (
        <div className="theme-subbar border-b border-[var(--theme-border)] bg-[var(--theme-surface)]/90 transition-colors duration-300">
          <div className="mx-auto flex max-w-[1400px] items-center gap-1.5 overflow-x-auto px-4 py-2 [scrollbar-width:none] sm:px-6 [&::-webkit-scrollbar]:hidden">
            <span className="mr-1 shrink-0 font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
              Competitions
            </span>
            <button
              onClick={() => handleSelectBroadcastCompetition("")}
              className={`shrink-0 rounded-md px-2.5 py-1 font-mono-num text-[11px] font-semibold transition-colors ${
                leagueFilter === ""
                  ? "bg-white/15 text-white"
                  : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
              }`}
            >
              ALL
            </button>
            {competitions.map((c) => {
              const t = resolveCompetitionTheme(c.code, c.name);
              const isSelectedFilter = leagueFilter === c.code;
              const isCurrentTheme = activeTheme.id === t.id;
              return (
                <button
                  key={`${c.code}-${c.season_year}`}
                  onClick={() =>
                    handleSelectBroadcastCompetition(isSelectedFilter ? "" : c.code)
                  }
                  style={
                    isSelectedFilter
                      ? { backgroundColor: t.accent, color: t.accentInk }
                      : isCurrentTheme
                        ? {
                            backgroundColor: t.accentSoft,
                            borderColor: t.accentBorder,
                            color: t.accent,
                          }
                        : undefined
                  }
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono-num text-[11px] font-semibold transition-all ${
                    isSelectedFilter
                      ? "border-transparent shadow-sm"
                      : isCurrentTheme
                        ? ""
                        : "border-transparent text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100"
                  }`}
                >
                  <span
                    className="h-1.5 w-1.5 rounded-full"
                    style={{
                      backgroundColor: isSelectedFilter ? t.accentInk : t.accent,
                    }}
                  />
                  <span>{t.shortLabel}</span>
                </button>
              );
            })}
            <span className="ml-auto hidden shrink-0 font-mono-num text-[10px] uppercase tracking-wider text-zinc-500 xl:inline">
              Active Theme: <strong style={{ color: activeTheme.accent }}>{activeTheme.label}</strong>
            </span>
          </div>
        </div>
      )}

      {/* Cross-Position Quick Switch Rail (Player Workspace) */}
      {workspace === "player" && featuredRoster.length > 0 && (
        <div className="theme-subbar border-b border-[var(--theme-border)] bg-black/20">
          <div className="mx-auto flex max-w-[1400px] items-center gap-1.5 overflow-x-auto px-4 py-1.5 [scrollbar-width:none] sm:px-6 [&::-webkit-scrollbar]:hidden">
            <span className="mr-1 shrink-0 font-mono-num text-[10px] uppercase tracking-wider text-zinc-600">
              {leagueFilter ? `${activeTheme.shortLabel} Stars` : "Quick Switch"}
            </span>
            {featuredRoster.map((p) => {
              const active = p.id === selectedPlayerId;
              return (
                <button
                  key={p.id}
                  onClick={() => {
                    setPreferredCompCode(leagueFilter || p.latest_competition_code);
                    setSelectedPlayerId(p.id);
                  }}
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1 text-xs transition-colors ${
                    active
                      ? "bg-white/[0.1] font-medium text-white"
                      : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-200"
                  }`}
                >
                  <span
                    className={`font-mono-num text-[10px] ${
                      active ? "theme-accent-text" : "text-zinc-500"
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

      {/* Main Editorial Workspace with Subtle Competition Ambient Glow */}
      <div className="theme-ambient-header">
        <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6">
          {workspace === "bestxi" && (
            <Suspense
              fallback={
                <div className="py-20 text-center font-mono-num text-xs text-zinc-500">
                  LOADING BEST XI ENGINE...
                </div>
              }
            >
              <BestXIWorkspace
                competitions={competitions}
                competitionFilter={leagueFilter}
                onCompetitionFilterChange={setLeagueFilter}
                onOpenPlayer={(pid, compCode) => {
                  setPreferredCompCode(compCode ?? null);
                  setSelectedPlayerId(pid);
                  setWorkspace("player");
                  setActiveTab("overview");
                }}
                theme={activeTheme}
              />
            </Suspense>
          )}

          {workspace === "scouting" && (
            <Suspense
              fallback={
                <div className="py-20 text-center font-mono-num text-xs text-zinc-500">
                  LOADING SCOUTING ENGINE...
                </div>
              }
            >
              <ScoutingWorkspace
                competitions={competitions}
                competitionFilter={leagueFilter}
                onCompetitionFilterChange={setLeagueFilter}
                onOpenPlayer={(pid, compCode) => {
                  setPreferredCompCode(compCode ?? null);
                  setSelectedPlayerId(pid);
                  setWorkspace("player");
                  setActiveTab("overview");
                }}
              />
            </Suspense>
          )}

          {workspace === "teams" && (
            <Suspense
              fallback={
                <div className="py-20 text-center font-mono-num text-xs text-zinc-500">
                  LOADING TEAM ANALYSIS...
                </div>
              }
            >
              <TeamWorkspace
                competitionFilter={leagueFilter}
                onActiveCompetitionChange={(code, name) => setTeamThemeComp({ code, name })}
                onOpenPlayer={(pid, compCode) => {
                  setPreferredCompCode(compCode ?? null);
                  setSelectedPlayerId(pid);
                  setWorkspace("player");
                  setActiveTab("overview");
                }}
              />
            </Suspense>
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
                <section className="mb-6 border-b border-[var(--theme-border)]">
                  <div className="flex flex-col justify-between gap-6 pb-6 lg:flex-row lg:items-end">
                    <div className="flex items-start gap-4">
                      <div
                        className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border font-display text-lg font-bold tracking-tight text-zinc-100"
                        style={{
                          backgroundColor: activeTheme.surface2,
                          borderColor: activeTheme.accentBorder,
                        }}
                      >
                        {getInitials(profile.full_name)}
                      </div>
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className="rounded px-2 py-0.5 font-mono-num text-[10px] font-bold uppercase tracking-widest"
                            style={{
                              backgroundColor: activeTheme.accent,
                              color: activeTheme.accentInk,
                            }}
                          >
                            {activeTheme.shortLabel}
                          </span>
                          <span className="theme-accent-text font-mono-num text-[11px] font-semibold uppercase tracking-widest">
                            {dashboard.position_evaluated} · {dashboard.position_label}
                          </span>
                          {expectations && (
                            <span className="rounded border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono-num text-[10px] text-zinc-300">
                              {expectations.classification}
                              {expectations.composite_percentile !== null
                                ? ` · ${ordinal(expectations.composite_percentile)} pct`
                                : ""}
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-3">
                          <h1 className="font-display text-3xl font-bold text-zinc-50 sm:text-4xl">
                            {profile.full_name}
                          </h1>
                          <div className="flex items-center gap-1.5">
                            <button
                              onClick={handleToggleWatchlist}
                              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                isPlayerBookmarked
                                  ? "theme-accent-pill"
                                  : "border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/25 hover:text-white"
                              }`}
                            >
                              <Bookmark
                                className="h-3 w-3"
                                fill={isPlayerBookmarked ? "currentColor" : "none"}
                              />
                              {isPlayerBookmarked ? "Shortlisted" : "Save"}
                            </button>
                            <button
                              onClick={() => setCardModalOpen(true)}
                              className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:border-white/25 hover:text-white"
                            >
                              <Download className="h-3 w-3" />
                              Export Card
                            </button>
                            <button
                              onClick={handleCopyShareLink}
                              className="inline-flex items-center gap-1.5 rounded-md border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition-colors hover:border-white/25 hover:text-white"
                            >
                              {copiedLink ? (
                                <>
                                  <Check className="h-3 w-3" style={{ color: activeTheme.accent }} />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Link2 className="h-3 w-3" />
                                  Share
                                </>
                              )}
                            </button>
                          </div>
                        </div>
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

                    <div className="grid grid-cols-2 divide-x divide-[var(--theme-border)] border-y border-[var(--theme-border)] py-3 sm:grid-cols-4 lg:border-y-0 lg:py-0">
                      {headlineMetrics.map((m, idx) => (
                        <div key={m.label} className={`${idx === 0 ? "pr-5 lg:px-6" : "px-5 lg:px-6"}`}>
                          <div className="text-[11px] font-medium text-zinc-500">{m.label}</div>
                          <div
                            className={`font-display font-mono-num mt-0.5 text-2xl font-bold sm:text-3xl ${
                              m.accent
                                ? "theme-accent-text"
                                : m.deltaSign === "pos"
                                  ? "theme-accent-text"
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

                  {/* Multi-Competition Season Pills right inside masthead when player spans multiple leagues/tournaments */}
                  {seasonOptions.length > 1 && (
                    <div className="mb-3 flex flex-wrap items-center gap-1.5">
                      <span className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
                        Player Competitions:
                      </span>
                      {seasonOptions.map((s) => {
                        const st = resolveCompetitionTheme(s.competition_code, s.competition_name);
                        const isActive =
                          s.season_year === selectedSeason &&
                          s.competition_code === selectedCompCode;
                        return (
                          <button
                            key={`${s.season_year}::${s.competition_code}`}
                            onClick={() => {
                              setSelectedSeason(s.season_year);
                              setSelectedCompCode(s.competition_code);
                              setLeagueFilter("");
                            }}
                            style={
                              isActive
                                ? {
                                    backgroundColor: st.accentSoft,
                                    borderColor: st.accentBorder,
                                    color: st.accent,
                                  }
                                : undefined
                            }
                            className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono-num text-[10px] font-medium transition-colors ${
                              isActive
                                ? ""
                                : "border-white/10 bg-white/[0.02] text-zinc-400 hover:border-white/25 hover:text-zinc-100"
                            }`}
                          >
                            <span
                              className="h-1.5 w-1.5 rounded-full"
                              style={{ backgroundColor: st.accent }}
                            />
                            {s.competition_name} {s.season_label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Complete 11-View Editorial Underline Tab Bar */}
                  <nav className="flex items-center gap-3.5 overflow-x-auto text-xs [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                    {[
                      { key: "overview" as TabKey, label: "Overview" },
                      { key: "shots" as TabKey, label: "Shots & Heatmaps" },
                      { key: "events" as TabKey, label: "Spatial Events" },
                      { key: "context" as TabKey, label: "PAdj & States" },
                      { key: "expectations" as TabKey, label: "Expectations" },
                      { key: "financial" as TabKey, label: "Financial" },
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
                            <span
                              className="absolute bottom-0 left-0 right-0 h-[2px]"
                              style={{ backgroundColor: activeTheme.accent }}
                            />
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
                      <div className="inline-flex rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-0.5 text-xs">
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
                                ? "bg-white/[0.12] text-white"
                                : "text-zinc-500 hover:text-zinc-300"
                            }`}
                          >
                            {m.label}
                          </button>
                        ))}
                      </div>
                      <button
                        onClick={() =>
                          setActiveTab(overviewPitchMode === "events" ? "events" : "shots")
                        }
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
                      theme={activeTheme}
                    />

                    {shotmap && shotmap.shots.length > 0 && <ShotOutcomeBar shots={shotmap.shots} />}

                    <div className="grid grid-cols-2 divide-x divide-[var(--theme-border)] rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] py-3 sm:grid-cols-4">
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
                    <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5">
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
                          <div className="theme-accent-text mt-1 text-xl font-semibold">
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
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${leaderProgressPct}%`,
                                backgroundColor: activeTheme.accent,
                              }}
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
                          className="theme-accent-pill inline-flex items-center gap-1 rounded border px-2.5 py-1 text-[11px] font-medium"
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
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-3">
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
                              ? "theme-accent-bg"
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
                        className="rounded-md border border-white/[0.1] bg-[var(--theme-canvas)] px-2.5 py-1.5 text-xs text-zinc-200 disabled:opacity-35"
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
                        className="rounded-md border border-white/[0.1] bg-[var(--theme-canvas)] px-2.5 py-1.5 text-xs text-zinc-200"
                      >
                        <option value="">Both Halves</option>
                        <option value="1st Half">1st Half</option>
                        <option value="2nd Half">2nd Half</option>
                      </select>
                      <select
                        value={venueFilter}
                        onChange={(e) => setVenueFilter(e.target.value)}
                        className="rounded-md border border-white/[0.1] bg-[var(--theme-canvas)] px-2.5 py-1.5 text-xs text-zinc-200"
                      >
                        <option value="">Home & Away</option>
                        <option value="Home">Home</option>
                        <option value="Away">Away</option>
                      </select>
                      <select
                        value={selectedMatchId ?? ""}
                        onChange={(e) =>
                          setSelectedMatchId(e.target.value ? Number(e.target.value) : null)
                        }
                        className="max-w-[200px] rounded-md border border-white/[0.1] bg-[var(--theme-canvas)] px-2.5 py-1.5 text-xs text-zinc-200"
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
                        className="rounded-md border border-white/[0.1] bg-[var(--theme-canvas)] px-2.5 py-1.5 font-mono-num text-[11px] text-zinc-300 hover:border-white/25"
                      >
                        {zoomHalf ? "Attacking 2/3" : "Full Pitch"}
                      </button>
                    </div>
                  </div>

                  {shotmap && (
                    <div className="grid grid-cols-2 divide-x divide-[var(--theme-border)] rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] py-3 sm:grid-cols-4">
                      <div className="px-4">
                        <div className="text-[11px] text-zinc-500">Filtered Shots</div>
                        <div className="font-mono-num text-xl font-semibold text-zinc-100">
                          {shotmap.total_shots}
                        </div>
                      </div>
                      <div className="px-4">
                        <div className="text-[11px] text-zinc-500">Goals</div>
                        <div className="theme-accent-text font-mono-num text-xl font-semibold">
                          {shotmap.goals}
                        </div>
                      </div>
                      <div className="px-4">
                        <div className="text-[11px] text-zinc-500">Total xG</div>
                        <div
                          className="font-mono-num text-xl font-semibold"
                          style={{ color: activeTheme.secondary }}
                        >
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
                    theme={activeTheme}
                  />
                </div>
              )}

              {/* TAB 3: SPATIAL EVENTS */}
              {activeTab === "events" && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-3">
                    <div className="flex flex-wrap gap-1">
                      {EVENT_FILTERS.map((ef) => (
                        <button
                          key={ef.key}
                          onClick={() => setEventTypeFilter(ef.key)}
                          className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                            eventTypeFilter === ef.key
                              ? "theme-accent-bg"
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
                  <PitchCanvas
                    mode="events"
                    events={eventsData?.events ?? []}
                    zoomHalf={false}
                    theme={activeTheme}
                  />
                  <PassSonarWidget data={tacticalProfile} theme={activeTheme} />
                </div>
              )}

              {/* TAB 4: PADJ & GAME-STATE CONTEXT */}
              {activeTab === "context" && (
                <Suspense
                  fallback={
                    <div className="py-16 text-center font-mono-num text-xs text-zinc-500">
                      LOADING CONTEXT-ADJUSTED TELEMETRY...
                    </div>
                  }
                >
                  <ContextAdjustedPanel
                    data={contextAdjusted}
                    loading={loadingContext}
                    theme={activeTheme}
                  />
                </Suspense>
              )}

              {/* TAB 5: EXPECTATIONS */}
              {activeTab === "expectations" && expectations && (
                <ExpectationsPanel data={expectations} />
              )}

              {/* TAB 5: FINANCIAL VALUE */}
              {activeTab === "financial" && (
                <FinancialPanel
                  data={financials}
                  syncing={syncingTM}
                  onSyncTransfermarkt={handleSyncTransfermarkt}
                />
              )}

              {/* TAB 6: FORM & PEAK */}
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

              {/* TAB 7: COMPARE */}
              {activeTab === "compare" && selectedPlayerId !== null && (
                <ComparePanel
                  primaryPlayerId={selectedPlayerId}
                  primaryPosition={dashboard?.position_evaluated ?? profile?.primary_position ?? null}
                  competitions={competitions}
                  initialCompareIds={compareSeedIds}
                />
              )}

              {/* TAB 8: REPORT */}
              {activeTab === "report" && (
                <Suspense
                  fallback={
                    <div className="py-16 text-center font-mono-num text-xs text-zinc-500">
                      LOADING REPORT GENERATOR...
                    </div>
                  }
                >
                  <ReportPanel report={report} loading={loadingReport} onRegenerate={loadReport} />
                </Suspense>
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
                  onOpenMatchStory={(mid) => setStoryMatchId(mid)}
                />
              )}

              {/* TAB 10: PROVENANCE */}
              {activeTab === "quality" && dataQuality && (
                <div className="space-y-6">
                  <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                    <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]">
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

                    <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]">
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
                          <div className="theme-accent-text font-display font-mono-num mt-1 text-3xl font-bold">
                            {dataQuality.validation_failures}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="overflow-hidden rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]">
                    <div className="border-b border-white/[0.07] px-4 py-3 text-xs font-semibold uppercase tracking-wider text-zinc-200">
                      Ingestion & Freshness Ledger
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-white/[0.07] bg-[var(--theme-surface-2)] font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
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
                                    log.status === "success" ? "theme-accent-text" : "text-[#fb7185]"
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
    </div>
  );
}
