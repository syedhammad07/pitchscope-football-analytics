import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { api } from "../api/client";
import { ScatterWorkspace } from "./ScatterWorkspace";
import type {
  CanonicalPosition,
  ScoutingRecommendResponse,
  SyncedCompetitionItem,
} from "../types/api";
import { POSITION_LABELS } from "../types/api";

const ALL_POSITIONS: Array<"ALL" | CanonicalPosition> = [
  "ALL",
  "GK",
  "CB",
  "FB",
  "CDM",
  "CM",
  "CAM",
  "W",
  "ST",
];

function fmtMv(val: number | null): string {
  if (val === null) return "—";
  if (val >= 1_000_000) return `€${(val / 1_000_000).toFixed(1)}M`;
  return `€${Math.round(val / 1000)}k`;
}

interface ScoutingWorkspaceProps {
  onOpenPlayer: (playerId: number, compCode?: string | null) => void;
  competitions: SyncedCompetitionItem[];
  competitionFilter: string;
  onCompetitionFilterChange: (code: string) => void;
}

export function ScoutingWorkspace({
  onOpenPlayer,
  competitions,
  competitionFilter,
  onCompetitionFilterChange,
}: ScoutingWorkspaceProps) {
  const [subView, setSubView] = useState<"recommender" | "scatter">("recommender");
  const [preset, setPreset] = useState<"all" | "outperformers" | "underrated" | "value">("outperformers");
  const [position, setPosition] = useState<string>("ALL");
  const [archetype, setArchetype] = useState<string>("");
  const [minMinutes, setMinMinutes] = useState<number>(270);
  const [minPercentile, setMinPercentile] = useState<number>(0);
  const [maxBudgetM, setMaxBudgetM] = useState<string>("");

  const [data, setData] = useState<ScoutingRecommendResponse | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    api
      .scoutingRecommend({
        position,
        competition_code: competitionFilter || undefined,
        archetype: archetype || undefined,
        preset,
        min_minutes: minMinutes,
        min_percentile: minPercentile,
        max_budget_eur: maxBudgetM ? Number(maxBudgetM) * 1_000_000 : undefined,
        limit: 40,
      })
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [position, competitionFilter, archetype, preset, minMinutes, minPercentile, maxBudgetM]);

  const visibleClusters =
    data?.clusters.filter((c) => position === "ALL" || c.position === position).slice(0, 6) ?? [];

  return (
    <div className="space-y-6">
      {/* Masthead */}
      <section className="border-b border-[var(--theme-border)] pb-5">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
          <div>
            <div className="font-mono-num text-[10px] uppercase tracking-[0.2em] text-[var(--theme-accent)]">
              Expansion · Talent Identification, Transfer Recommender & ML Clustering
            </div>
            <h1 className="font-display mt-1 text-3xl font-bold text-zinc-50">
              Scouting & Recruitment Engine
            </h1>
            <p className="mt-1 text-xs text-zinc-400">
              Data-driven K-Means playing-style archetypes and positional per-90 suitability ranking across all 8 roles.
            </p>
          </div>

          {data && (
            <div className="grid grid-cols-3 divide-x divide-white/[0.08] text-xs">
              <div className="pr-5">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">Evaluated Pool</div>
                <div className="font-display font-mono-num mt-0.5 text-2xl font-bold text-zinc-100">
                  {data.summary.total_evaluated}
                </div>
              </div>
              <div className="px-5">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">Shortlist</div>
                <div className="font-display font-mono-num mt-0.5 text-2xl font-bold text-[var(--theme-accent)]">
                  {data.summary.matching_candidates}
                </div>
              </div>
              <div className="pl-5">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">Cluster Silhouette</div>
                <div className="font-display font-mono-num mt-0.5 text-2xl font-bold text-zinc-100">
                  {data.summary.avg_cluster_silhouette !== null
                    ? data.summary.avg_cluster_silhouette.toFixed(2)
                    : "—"}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Sub-view Switcher: Recommender & Clusters vs 2D Moneyball Scatter */}
        <div className="mt-4 inline-flex rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface)] p-0.5 text-xs">
          <button
            onClick={() => setSubView("recommender")}
            className={`rounded px-3 py-1.5 font-medium transition-colors ${
              subView === "recommender" ? "theme-accent-bg" : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            Recommender & ML Clusters
          </button>
          <button
            onClick={() => setSubView("scatter")}
            className={`rounded px-3 py-1.5 font-medium transition-colors ${
              subView === "scatter" ? "theme-accent-bg" : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            2D Moneyball Scatter
          </button>
        </div>
      </section>

      {subView === "scatter" ? (
        <ScatterWorkspace
          competitions={competitions}
          competitionFilter={competitionFilter}
          onCompetitionFilterChange={onCompetitionFilterChange}
          onOpenPlayer={onOpenPlayer}
        />
      ) : (
        <>

      {/* Filter & Preset Controls */}
      <div className="space-y-3 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Talent Discovery Presets */}
          <div className="flex flex-wrap gap-1">
            {[
              { key: "outperformers" as const, label: "Peer Outperformers (≥75th)" },
              { key: "underrated" as const, label: "Underrated Signals" },
              { key: "value" as const, label: "Synced Value Pool" },
              { key: "all" as const, label: "All Eligible" },
            ].map((item) => (
              <button
                key={item.key}
                onClick={() => setPreset(item.key)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  preset === item.key
                    ? "bg-[var(--theme-accent)] text-[var(--theme-accent-ink)]"
                    : "text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100"
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {/* Position Pills */}
          <div className="flex flex-wrap gap-1">
            {ALL_POSITIONS.map((pos) => (
              <button
                key={pos}
                onClick={() => {
                  setPosition(pos);
                  setArchetype("");
                }}
                className={`rounded px-2.5 py-1 font-mono-num text-[11px] font-medium transition-colors ${
                  position === pos
                    ? "bg-white/[0.14] text-white"
                    : "text-zinc-500 hover:bg-white/[0.05] hover:text-zinc-200"
                }`}
              >
                {pos}
              </button>
            ))}
          </div>
        </div>

        {/* Fine-Grained Transfer Recommendation Filters */}
        <div className="grid grid-cols-2 gap-2.5 border-t border-white/[0.07] pt-3 sm:grid-cols-5">
          <select
            value={competitionFilter}
            onChange={(e) => onCompetitionFilterChange(e.target.value)}
            className="rounded-md border border-white/[0.1] bg-[var(--theme-canvas)] px-2.5 py-1.5 text-xs text-zinc-200"
          >
            <option value="">Competition: All ({competitions.length})</option>
            {competitions.map((c) => (
              <option key={`${c.code}-${c.season_year}`} value={c.code}>
                {c.name} ({c.season_label})
              </option>
            ))}
          </select>

          <select
            value={archetype}
            onChange={(e) => setArchetype(e.target.value)}
            className="rounded-md border border-white/[0.1] bg-[var(--theme-canvas)] px-2.5 py-1.5 text-xs text-zinc-200"
          >
            <option value="">Style: All Archetypes</option>
            {(data?.available_archetypes ?? []).map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>

          <select
            value={minMinutes}
            onChange={(e) => setMinMinutes(Number(e.target.value))}
            className="rounded-md border border-white/[0.1] bg-[var(--theme-canvas)] px-2.5 py-1.5 font-mono-num text-xs text-zinc-200"
          >
            <option value={180}>Min Mins: 180&apos;</option>
            <option value={270}>Min Mins: 270&apos;</option>
            <option value={450}>Min Mins: 450&apos;</option>
            <option value={900}>Min Mins: 900&apos;</option>
            <option value={1500}>Min Mins: 1500&apos;</option>
          </select>

          <select
            value={minPercentile}
            onChange={(e) => setMinPercentile(Number(e.target.value))}
            className="rounded-md border border-white/[0.1] bg-[var(--theme-canvas)] px-2.5 py-1.5 font-mono-num text-xs text-zinc-200"
          >
            <option value={0}>Min Pct: Any</option>
            <option value={50}>Min Pct: ≥ 50th</option>
            <option value={70}>Min Pct: ≥ 70th</option>
            <option value={80}>Min Pct: ≥ 80th</option>
          </select>

          <select
            value={maxBudgetM}
            onChange={(e) => setMaxBudgetM(e.target.value)}
            className="rounded-md border border-white/[0.1] bg-[var(--theme-canvas)] px-2.5 py-1.5 font-mono-num text-xs text-zinc-200"
          >
            <option value="">Budget: Any</option>
            <option value="25">Budget ≤ €25M</option>
            <option value="50">Budget ≤ €50M</option>
            <option value="100">Budget ≤ €100M</option>
          </select>
        </div>
      </div>

      {/* ML Playing-Style Archetype Clusters */}
      {position !== "ALL" && visibleClusters.length > 0 && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold uppercase tracking-wider text-zinc-300">
              K-Means Playing-Style Clusters — {POSITION_LABELS[position as CanonicalPosition]}
            </span>
            <span className="font-mono-num text-[11px] text-zinc-500">
              Click a cluster to filter shortlist
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {visibleClusters.map((c) => {
              const selected = archetype === c.archetype;
              return (
                <button
                  key={`${c.position}-${c.cluster_id}`}
                  onClick={() => setArchetype(selected ? "" : c.archetype)}
                  className={`rounded-lg border p-4 text-left transition-colors ${
                    selected
                      ? "border-[var(--theme-accent-border)] bg-[var(--theme-accent-soft)]"
                      : "border-[var(--theme-border)] bg-[var(--theme-surface)] hover:border-white/20"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-zinc-100">{c.archetype}</span>
                    <span className="font-mono-num text-[11px] text-zinc-500">
                      {c.player_count} players
                    </span>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {c.signature_traits.map((tr) => (
                      <span
                        key={tr.metric}
                        className="rounded border border-[var(--theme-border)] bg-[var(--theme-canvas)] px-2 py-0.5 font-mono-num text-[10px] text-zinc-300"
                      >
                        {tr.metric.split(" /")[0]}{" "}
                        <span className={tr.z_score >= 0 ? "text-[var(--theme-accent)]" : "text-zinc-500"}>
                          {tr.z_score >= 0 ? "+" : ""}
                          {tr.z_score}σ
                        </span>
                      </span>
                    ))}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Shortlist Ledger */}
      <div className="overflow-hidden rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3 text-xs">
          <span className="font-semibold uppercase tracking-wider text-zinc-200">
            Recommended Talent Shortlist
          </span>
          <span className="font-mono-num text-[11px] text-zinc-500">
            {loading ? "Computing..." : `${data?.recommendations.length ?? 0} candidates shown`}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/[0.07] bg-[var(--theme-surface-2)] font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-4 py-2.5">Player</th>
                <th className="px-3 py-2.5">Role</th>
                <th className="px-3 py-2.5">ML Archetype</th>
                <th className="px-3 py-2.5 text-right">Mins</th>
                <th className="px-3 py-2.5 text-right">Peer Pct</th>
                <th className="px-3 py-2.5 text-right">Suitability</th>
                <th className="px-3 py-2.5 text-right">Est. Value</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {(data?.recommendations ?? []).map((r) => (
                <tr key={`${r.player_id}-${r.position}`} className="hover:bg-white/[0.025]">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold text-zinc-100">{r.player_name}</span>
                      {r.tags.includes("Underrated Signal") && (
                        <span className="rounded border border-[#38bdf8]/30 bg-[#38bdf8]/10 px-1.5 py-0.5 font-mono-num text-[9px] uppercase text-[#38bdf8]">
                          Underrated
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-500">
                      {r.team_name ?? "—"} · {r.competition_name} {r.season_label}
                    </div>
                  </td>
                  <td className="px-3 py-3 font-mono-num text-[11px] text-zinc-300">{r.position}</td>
                  <td className="px-3 py-3">
                    <span className="rounded border border-white/10 bg-white/[0.03] px-2 py-0.5 text-[11px] text-zinc-300">
                      {r.archetype}
                    </span>
                  </td>
                  <td className="font-mono-num px-3 py-3 text-right text-zinc-400">{r.minutes}&apos;</td>
                  <td className="font-mono-num px-3 py-3 text-right font-semibold text-zinc-200">
                    {r.composite_percentile.toFixed(1)}
                  </td>
                  <td className="font-mono-num px-3 py-3 text-right font-bold text-[var(--theme-accent)]">
                    {r.suitability_score.toFixed(1)}
                  </td>
                  <td className="font-mono-num px-3 py-3 text-right text-zinc-400">
                    {fmtMv(r.market_value_eur)}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => onOpenPlayer(r.player_id, r.competition_code)}
                      className="inline-flex items-center gap-1 rounded border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:border-[var(--theme-accent-border)] hover:text-[var(--theme-accent)]"
                    >
                      Dossier
                      <ArrowUpRight className="h-3 w-3" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {data && (
        <div className="rounded-lg border border-white/[0.07] bg-[var(--theme-surface-2)] p-4 text-[11px] text-zinc-500">
          {data.notes.map((n, i) => (
            <div key={i}>• {n}</div>
          ))}
        </div>
      )}
        </>
      )}
    </div>
  );
}
