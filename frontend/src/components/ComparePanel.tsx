import { useEffect, useState } from "react";
import { Plus, Search, X } from "lucide-react";
import {
  Legend,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import { api } from "../api/client";
import type {
  CanonicalPosition,
  ComparisonResponse,
  PlayerSearchResult,
  SimilarPlayersResponse,
  SyncedCompetitionItem,
} from "../types/api";
import { ordinal } from "../utils/format";

const SERIES_COLORS = ["var(--theme-accent)", "#38bdf8", "#fb7185", "#a78bfa"];

function fmtEurShort(val: number | null): string {
  if (val === null) return "—";
  if (val >= 1_000_000) return `€${(val / 1_000_000).toFixed(1)}M`;
  return `€${Math.round(val / 1000)}k`;
}

interface ComparePanelProps {
  primaryPlayerId: number;
  primaryPosition: CanonicalPosition | null;
  competitions?: SyncedCompetitionItem[];
  initialCompareIds?: number[];
}

export function ComparePanel({
  primaryPlayerId,
  primaryPosition,
  competitions = [],
  initialCompareIds,
}: ComparePanelProps) {
  const [compareIds, setCompareIds] = useState<number[]>(
    initialCompareIds && initialCompareIds.length >= 2
      ? initialCompareIds.slice(0, 4)
      : [primaryPlayerId]
  );
  const [query, setQuery] = useState("");
  const [leagueFilter, setLeagueFilter] = useState("");
  const [suggestions, setSuggestions] = useState<PlayerSearchResult[]>([]);
  const [similarData, setSimilarData] = useState<SimilarPlayersResponse | null>(null);
  const [result, setResult] = useState<ComparisonResponse | null>(null);
  const [loading, setLoading] = useState(false);

  // Load cosine-similarity lookalike players for the primary player
  useEffect(() => {
    api
      .getSimilarPlayers(primaryPlayerId, primaryPosition ?? undefined, 8)
      .then(setSimilarData)
      .catch(() => setSimilarData(null));
  }, [primaryPlayerId, primaryPosition]);

  // Sync external shortlist comparison requests when supplied
  useEffect(() => {
    if (initialCompareIds && initialCompareIds.length >= 2) {
      setCompareIds(initialCompareIds.slice(0, 4));
    }
  }, [initialCompareIds]);

  // Keep primary player synced & auto-suggest a top same-position peer on first open
  useEffect(() => {
    setCompareIds((prev) => {
      if (prev.includes(primaryPlayerId)) return prev;
      const rest = prev.filter((id) => id !== primaryPlayerId);
      return [primaryPlayerId, ...rest].slice(0, 4);
    });
  }, [primaryPlayerId]);

  useEffect(() => {
    api
      .searchPlayers(
        query,
        query || leagueFilter ? undefined : primaryPosition ?? undefined,
        25,
        leagueFilter || undefined
      )
      .then((res) => {
        const filtered = res.filter((p) => p.id !== primaryPlayerId);
        setSuggestions(filtered);
        // Auto-add top same-position peer when only 1 player is selected
        setCompareIds((prev) => {
          if (prev.length === 1 && filtered.length > 0) {
            return [primaryPlayerId, filtered[0].id];
          }
          return prev;
        });
      })
      .catch(() => {});
  }, [query, leagueFilter, primaryPlayerId, primaryPosition]);

  useEffect(() => {
    if (compareIds.length < 2) {
      setResult(null);
      return;
    }
    setLoading(true);
    api
      .comparePlayers(compareIds, primaryPosition ?? undefined)
      .then(setResult)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [compareIds, primaryPosition]);

  const addPlayer = (id: number) => {
    setCompareIds((prev) => (prev.includes(id) || prev.length >= 4 ? prev : [...prev, id]));
  };
  const removePlayer = (id: number) => {
    if (id === primaryPlayerId) return;
    setCompareIds((prev) => prev.filter((x) => x !== id));
  };

  return (
    <div className="space-y-6">
      {/* Player Selection Strip */}
      <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
              Multi-Player Comparison Engine · Up to 4 Players
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {result?.players.map((p, idx) => (
                <span
                  key={p.player_id}
                  className="inline-flex items-center gap-2 rounded-md border border-white/15 bg-[var(--theme-canvas)] px-2.5 py-1 text-xs font-medium text-zinc-100"
                >
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: SERIES_COLORS[idx % SERIES_COLORS.length] }}
                  />
                  {p.player_name}
                  <span className="font-mono-num text-[10px] text-zinc-500">
                    {p.primary_position}
                  </span>
                  {p.player_id !== primaryPlayerId && (
                    <button
                      onClick={() => removePlayer(p.player_id)}
                      className="text-zinc-500 hover:text-zinc-200"
                      aria-label={`Remove ${p.player_name}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {competitions.length > 0 && (
              <select
                value={leagueFilter}
                onChange={(e) => setLeagueFilter(e.target.value)}
                aria-label="Filter comparison peers by league"
                className="rounded-md border border-white/[0.1] bg-[var(--theme-canvas)] px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-white/25"
              >
                <option value="">All Leagues & Tournaments</option>
                {competitions.map((c) => (
                  <option key={`${c.code}-${c.season_year}`} value={c.code}>
                    {c.name} ({c.season_label})
                  </option>
                ))}
              </select>
            )}
            <div className="relative w-full sm:w-56">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-zinc-500" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Add player to compare..."
                className="w-full rounded-md border border-white/[0.1] bg-[var(--theme-canvas)] py-1.5 pl-8 pr-3 text-xs text-zinc-100 placeholder-zinc-500 outline-none focus:border-white/25"
              />
            </div>
          </div>
        </div>

        {/* Peer Quick-Add Chips */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-3">
          <span className="font-mono-num text-[10px] uppercase text-zinc-500">Add Peer:</span>
          {suggestions
            .filter((s) => !compareIds.includes(s.id))
            .slice(0, 6)
            .map((s) => (
              <button
                key={s.id}
                onClick={() => addPlayer(s.id)}
                disabled={compareIds.length >= 4}
                className="inline-flex items-center gap-1 rounded border border-[var(--theme-border)] bg-white/[0.03] px-2 py-0.5 text-[11px] text-zinc-300 hover:border-white/20 hover:text-white disabled:opacity-40"
              >
                <Plus className="h-3 w-3 text-zinc-500" />
                {s.full_name}
                <span className="font-mono-num text-[10px] text-zinc-500">{s.primary_position}</span>
              </button>
            ))}
        </div>
      </div>

      {/* Limitations Banner (Cross-league, Cross-position, Minutes disparity) */}
      {result && result.limitations.length > 0 && (
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/[0.06] px-4 py-3 text-xs text-amber-200/90">
          <div className="font-mono-num text-[10px] font-semibold uppercase tracking-wider text-amber-300">
            Comparison Context & Limitations
          </div>
          <ul className="mt-1 space-y-1 text-[11px]">
            {result.limitations.map((lim, i) => (
              <li key={i}>• {lim}</li>
            ))}
          </ul>
        </div>
      )}

      {loading && (
        <div className="py-12 text-center font-mono-num text-xs text-zinc-500">
          COMPUTING MULTI-PLAYER PERCENTILES...
        </div>
      )}

      {result && !loading && (
        <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
          {/* Radar Overlay */}
          <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5 xl:col-span-5">
            <div className="mb-2 flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                {result.evaluation_position_label} Percentile Radar
              </h3>
              <span className="font-mono-num text-[10px] text-zinc-500">PER-90 PEER PERCENTILES</span>
            </div>
            <div className="h-[340px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={result.radar_data} outerRadius="70%">
                  <PolarGrid stroke="rgba(255,255,255,0.08)" />
                  <PolarAngleAxis
                    dataKey="axis"
                    tick={{ fill: "#a1a1aa", fontSize: 10 }}
                  />
                  <PolarRadiusAxis
                    domain={[0, 100]}
                    tickCount={5}
                    tick={{ fill: "#52525b", fontSize: 9 }}
                    axisLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: "#09090b",
                      borderColor: "rgba(255,255,255,0.14)",
                      borderRadius: "8px",
                      fontSize: "11px",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  {result.players.map((p, idx) => (
                    <Radar
                      key={p.player_id}
                      name={p.player_name}
                      dataKey={p.player_name}
                      stroke={SERIES_COLORS[idx % SERIES_COLORS.length]}
                      strokeWidth={2}
                      fill={SERIES_COLORS[idx % SERIES_COLORS.length]}
                      fillOpacity={0.14}
                    />
                  ))}
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Side-by-Side Per-90 Comparison Matrix */}
          <div className="overflow-hidden rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] xl:col-span-7">
            <div className="border-b border-white/[0.07] px-4 py-3 text-xs font-semibold uppercase tracking-wider text-zinc-200">
              Side-by-Side Per-90 & Context Matrix
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/[0.07] bg-[var(--theme-surface-2)] font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
                  <tr>
                    <th className="px-4 py-2.5">Metric</th>
                    {result.players.map((p, idx) => (
                      <th key={p.player_id} className="px-3 py-2.5 text-right">
                        <span style={{ color: SERIES_COLORS[idx % SERIES_COLORS.length] }}>
                          {p.player_name}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {[
                    { label: "Club", render: (p: ComparisonResponse["players"][0]) => p.team_name ?? "—" },
                    {
                      label: "Competition",
                      render: (p: ComparisonResponse["players"][0]) => `${p.competition_name} ${p.season_label}`,
                    },
                    {
                      label: "Minutes (Apps)",
                      render: (p: ComparisonResponse["players"][0]) => `${p.minutes ?? 0}' (${p.matches ?? 0})`,
                    },
                    {
                      label: "Composite Percentile",
                      render: (p: ComparisonResponse["players"][0]) =>
                        p.composite_percentile !== null ? ordinal(p.composite_percentile) : "—",
                    },
                    {
                      label: "Expectations",
                      render: (p: ComparisonResponse["players"][0]) => p.expectations_classification,
                    },
                    { label: "Current Form", render: (p: ComparisonResponse["players"][0]) => p.current_form },
                    {
                      label: "Goals / 90 (Total)",
                      render: (p: ComparisonResponse["players"][0]) =>
                        `${p.goals_per_90?.toFixed(2) ?? "—"} (${p.goals ?? 0})`,
                    },
                    {
                      label: "Assists / 90 (Total)",
                      render: (p: ComparisonResponse["players"][0]) =>
                        `${p.assists_per_90?.toFixed(2) ?? "—"} (${p.assists ?? 0})`,
                    },
                    {
                      label: "xG / 90",
                      render: (p: ComparisonResponse["players"][0]) => p.xg_per_90?.toFixed(2) ?? "—",
                    },
                    {
                      label: "xA / 90",
                      render: (p: ComparisonResponse["players"][0]) => p.xa_per_90?.toFixed(2) ?? "—",
                    },
                    {
                      label: "Prog Passes / 90",
                      render: (p: ComparisonResponse["players"][0]) =>
                        p.progressive_passes_per_90?.toFixed(2) ?? "—",
                    },
                    {
                      label: "Prog Carries / 90",
                      render: (p: ComparisonResponse["players"][0]) =>
                        p.progressive_carries_per_90?.toFixed(2) ?? "—",
                    },
                    {
                      label: "Tackles+Ints / 90",
                      render: (p: ComparisonResponse["players"][0]) =>
                        p.defensive_actions_per_90?.toFixed(2) ?? "—",
                    },
                    {
                      label: "Est. Market Value",
                      render: (p: ComparisonResponse["players"][0]) => fmtEurShort(p.market_value_eur),
                    },
                  ].map((row) => (
                    <tr key={row.label} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-2 text-zinc-400">{row.label}</td>
                      {result.players.map((p) => (
                        <td
                          key={p.player_id}
                          className="font-mono-num px-3 py-2 text-right font-medium text-zinc-100"
                        >
                          {row.render(p)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Cosine Similarity Player Lookalikes (Section 23C ML Similarity) */}
      {similarData && similarData.similar_players.length > 0 && (
        <div className="overflow-hidden rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.07] px-4 py-3 text-xs">
            <div>
              <span className="font-semibold uppercase tracking-wider text-zinc-200">
                ML Cosine Similarity — Closest {similarData.position_label ?? similarData.position} Profiles
              </span>
              {similarData.archetype && (
                <span className="ml-2 rounded border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono-num text-[10px] text-[var(--theme-accent)]">
                  {similarData.archetype}
                </span>
              )}
            </div>
            <span className="font-mono-num text-[10px] text-zinc-500">
              Pool: {similarData.peer_pool_size} peers · Click to overlay on radar
            </span>
          </div>
          <div className="grid grid-cols-1 divide-y divide-white/[0.06] sm:grid-cols-2 sm:divide-x sm:divide-y-0 lg:grid-cols-4">
            {similarData.similar_players.slice(0, 4).map((sp) => {
              const alreadyAdded = compareIds.includes(sp.player_id);
              return (
                <button
                  key={sp.player_id}
                  onClick={() => addPlayer(sp.player_id)}
                  disabled={alreadyAdded || compareIds.length >= 4}
                  className="p-4 text-left transition-colors hover:bg-white/[0.03] disabled:opacity-50"
                >
                  <div className="flex items-center justify-between">
                    <span className="truncate text-xs font-semibold text-zinc-100">
                      {sp.player_name}
                    </span>
                    <span className="font-mono-num text-xs font-bold text-[var(--theme-accent)]">
                      {sp.similarity_pct.toFixed(1)}%
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-zinc-500">
                    {sp.team_name} · {sp.competition_name}
                  </div>
                  <div className="mt-2 flex items-center justify-between font-mono-num text-[10px] text-zinc-400">
                    <span>{sp.archetype}</span>
                    <span>{ordinal(sp.composite_percentile)}</span>
                  </div>
                  {sp.shared_traits.length > 0 && (
                    <div className="mt-1.5 truncate text-[10px] text-zinc-500">
                      Shared: {sp.shared_traits.join(", ")}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
