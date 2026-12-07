import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import {
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { api } from "../api/client";
import { resolveCompetitionTheme } from "../theme/competitionThemes";
import type {
  CanonicalPosition,
  ScatterExplorerResponse,
  ScatterPoint,
  SyncedCompetitionItem,
} from "../types/api";
import { ordinal } from "../utils/format";

const POSITIONS: Array<"ALL" | CanonicalPosition> = [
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

const PRESETS = [
  {
    label: "Progression Engine",
    x: "progressive_passes_per_90",
    y: "progressive_carries_per_90",
    pos: "ALL",
  },
  {
    label: "Attacking Output",
    x: "xg_per_90",
    y: "xa_per_90",
    pos: "ALL",
  },
  {
    label: "Finishing vs xG",
    x: "xg_per_90",
    y: "goals_minus_xg",
    pos: "ST",
  },
  {
    label: "Defensive Disruption",
    x: "defensive_actions_per_90",
    y: "pass_accuracy_pct",
    pos: "CDM",
  },
];

interface ScatterWorkspaceProps {
  competitions: SyncedCompetitionItem[];
  competitionFilter: string;
  onCompetitionFilterChange: (code: string) => void;
  onOpenPlayer: (playerId: number, competitionCode?: string | null) => void;
}

export function ScatterWorkspace({
  competitions,
  competitionFilter,
  onCompetitionFilterChange,
  onOpenPlayer,
}: ScatterWorkspaceProps) {
  const [position, setPosition] = useState<string>("ALL");
  const [xMetric, setXMetric] = useState<string>("progressive_passes_per_90");
  const [yMetric, setYMetric] = useState<string>("progressive_carries_per_90");
  const [minMinutes, setMinMinutes] = useState<number>(270);
  const [data, setData] = useState<ScatterExplorerResponse | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    api
      .getScatterExplorer({
        position,
        competition_code: competitionFilter || undefined,
        x_metric: xMetric,
        y_metric: yMetric,
        min_minutes: minMinutes,
        limit: 320,
      })
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [position, competitionFilter, xMetric, yMetric, minMinutes]);

  const topQuadrant = (data?.points ?? [])
    .filter(
      (pt) =>
        data?.median_x !== null &&
        data?.median_y !== null &&
        pt.x >= (data?.median_x ?? 0) &&
        pt.y >= (data?.median_y ?? 0)
    )
    .sort((a, b) => b.x + b.y - (a.x + a.y))
    .slice(0, 12);

  return (
    <div className="space-y-5">
      {/* Presets & Controls Strip */}
      <div className="space-y-3 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
              Quadrant Presets
            </span>
            {PRESETS.map((pr) => {
              const active = xMetric === pr.x && yMetric === pr.y;
              return (
                <button
                  key={pr.label}
                  onClick={() => {
                    setXMetric(pr.x);
                    setYMetric(pr.y);
                    if (pr.pos !== "ALL") setPosition(pr.pos);
                  }}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    active
                      ? "theme-accent-bg"
                      : "border border-white/10 bg-white/[0.03] text-zinc-300 hover:border-white/25 hover:text-white"
                  }`}
                >
                  {pr.label}
                </button>
              );
            })}
          </div>
          <span className="font-mono-num text-[11px] text-zinc-500">
            {loading ? "Updating..." : `${data?.player_count ?? 0} verified players plotted`}
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 border-t border-white/[0.06] pt-3 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <label className="mb-1 block font-mono-num text-[10px] uppercase text-zinc-500">
              X-Axis Metric
            </label>
            <select
              value={xMetric}
              onChange={(e) => setXMetric(e.target.value)}
              className="w-full rounded-md border border-white/10 bg-[var(--theme-canvas)] px-2.5 py-1.5 text-xs text-zinc-200 outline-none"
            >
              {(data?.available_metrics ?? []).map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block font-mono-num text-[10px] uppercase text-zinc-500">
              Y-Axis Metric
            </label>
            <select
              value={yMetric}
              onChange={(e) => setYMetric(e.target.value)}
              className="w-full rounded-md border border-white/10 bg-[var(--theme-canvas)] px-2.5 py-1.5 text-xs text-zinc-200 outline-none"
            >
              {(data?.available_metrics ?? []).map((m) => (
                <option key={m.key} value={m.key}>
                  {m.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block font-mono-num text-[10px] uppercase text-zinc-500">
              Position Pool
            </label>
            <select
              value={position}
              onChange={(e) => setPosition(e.target.value)}
              className="w-full rounded-md border border-white/10 bg-[var(--theme-canvas)] px-2.5 py-1.5 text-xs text-zinc-200 outline-none"
            >
              {POSITIONS.map((p) => (
                <option key={p} value={p}>
                  {p === "ALL" ? "All Positions" : p}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block font-mono-num text-[10px] uppercase text-zinc-500">
              Competition
            </label>
            <select
              value={competitionFilter}
              onChange={(e) => onCompetitionFilterChange(e.target.value)}
              className="w-full rounded-md border border-white/10 bg-[var(--theme-canvas)] px-2.5 py-1.5 text-xs text-zinc-200 outline-none"
            >
              <option value="">All Leagues & Tournaments</option>
              {competitions.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="mb-1 block font-mono-num text-[10px] uppercase text-zinc-500">
              Min Minutes
            </label>
            <select
              value={minMinutes}
              onChange={(e) => setMinMinutes(Number(e.target.value))}
              className="w-full rounded-md border border-white/10 bg-[var(--theme-canvas)] px-2.5 py-1.5 font-mono-num text-xs text-zinc-200 outline-none"
            >
              {[180, 270, 450, 900, 1200].map((m) => (
                <option key={m} value={m}>
                  ≥ {m}&apos;
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Main Split: Interactive Scatter Quadrant + Top-Right Outliers Table */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5 xl:col-span-8">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <span className="font-semibold uppercase tracking-wider text-zinc-200">
                {data?.x_metric.label ?? xMetric} vs {data?.y_metric.label ?? yMetric}
              </span>
              <span className="ml-2 font-mono-num text-[10px] text-zinc-500">
                Dashed lines = cohort medians · Click any dot to open dossier
              </span>
            </div>
            {data?.median_x !== null && data?.median_y !== null && data && (
              <span className="font-mono-num text-[10px] text-zinc-400">
                Median ({data.median_x.toFixed(2)}, {data.median_y.toFixed(2)})
              </span>
            )}
          </div>

          <div className="h-[440px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 14, right: 18, bottom: 26, left: 4 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" />
                <XAxis
                  type="number"
                  dataKey="x"
                  name={data?.x_metric.label ?? xMetric}
                  tick={{ fill: "#71717a", fontSize: 10 }}
                  axisLine={{ stroke: "rgba(255,255,255,0.12)" }}
                  tickLine={false}
                  label={{
                    value: data?.x_metric.label ?? xMetric,
                    position: "bottom",
                    offset: 6,
                    fill: "#a1a1aa",
                    fontSize: 11,
                  }}
                />
                <YAxis
                  type="number"
                  dataKey="y"
                  name={data?.y_metric.label ?? yMetric}
                  tick={{ fill: "#71717a", fontSize: 10 }}
                  axisLine={{ stroke: "rgba(255,255,255,0.12)" }}
                  tickLine={false}
                  label={{
                    value: data?.y_metric.label ?? yMetric,
                    angle: -90,
                    position: "insideLeft",
                    offset: 10,
                    fill: "#a1a1aa",
                    fontSize: 11,
                  }}
                />
                <ZAxis type="number" dataKey="minutes" range={[36, 130]} name="Minutes" />
                {data?.median_x !== null && data?.median_x !== undefined && (
                  <ReferenceLine
                    x={data.median_x}
                    stroke="rgba(255,255,255,0.28)"
                    strokeDasharray="4 4"
                  />
                )}
                {data?.median_y !== null && data?.median_y !== undefined && (
                  <ReferenceLine
                    y={data.median_y}
                    stroke="rgba(255,255,255,0.28)"
                    strokeDasharray="4 4"
                  />
                )}
                <Tooltip
                  cursor={{ strokeDasharray: "3 3", stroke: "rgba(255,255,255,0.25)" }}
                  content={({ active, payload }) => {
                    if (!active || !payload || !payload.length) return null;
                    const pt = payload[0].payload as ScatterPoint;
                    const ct = resolveCompetitionTheme(pt.competition_code, pt.competition_name);
                    return (
                      <div className="w-56 rounded-lg border border-white/15 bg-[#09090b]/95 p-3 text-xs shadow-2xl">
                        <div className="flex items-center justify-between gap-2">
                          <span className="truncate font-semibold text-zinc-100">
                            {pt.player_name}
                          </span>
                          <span
                            className="shrink-0 rounded px-1.5 py-0.5 font-mono-num text-[9px] font-bold"
                            style={{ backgroundColor: ct.accent, color: ct.accentInk }}
                          >
                            {ct.shortLabel}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-zinc-400">
                          {pt.position} · {pt.team_name ?? "—"} ({pt.minutes}&apos;)
                        </div>
                        <div className="mt-2 space-y-1 border-t border-white/10 pt-2 font-mono-num text-[11px]">
                          <div className="flex justify-between">
                            <span className="text-zinc-500">{data?.x_metric.label}</span>
                            <span className="font-semibold text-zinc-100">{pt.x.toFixed(2)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span className="text-zinc-500">{data?.y_metric.label}</span>
                            <span className="font-semibold text-zinc-100">{pt.y.toFixed(2)}</span>
                          </div>
                          {pt.composite_percentile !== null && (
                            <div className="flex justify-between">
                              <span className="text-zinc-500">Peer Percentile</span>
                              <span style={{ color: ct.accent }} className="font-semibold">
                                {ordinal(pt.composite_percentile)}
                              </span>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  }}
                />
                <Scatter
                  data={data?.points ?? []}
                  onClick={(entry) => {
                    const pt = entry as unknown as ScatterPoint;
                    if (pt?.player_id) {
                      onOpenPlayer(pt.player_id, pt.competition_code);
                    }
                  }}
                  className="cursor-pointer"
                >
                  {(data?.points ?? []).map((pt) => {
                    const ct = resolveCompetitionTheme(pt.competition_code, pt.competition_name);
                    return (
                      <Cell
                        key={pt.player_id}
                        fill={ct.accent}
                        fillOpacity={0.78}
                        stroke="#09090b"
                        strokeWidth={0.8}
                      />
                    );
                  })}
                </Scatter>
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Right: Elite Top-Right Quadrant Leaders */}
        <div className="overflow-hidden rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] xl:col-span-4">
          <div className="border-b border-white/[0.07] px-4 py-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
              Top-Right Quadrant Outliers
            </div>
            <div className="mt-0.5 font-mono-num text-[10px] text-zinc-500">
              Above cohort median on both axes
            </div>
          </div>
          <div className="divide-y divide-white/[0.05]">
            {topQuadrant.length === 0 ? (
              <div className="p-5 text-xs text-zinc-500">
                Adjust filters or metrics to surface dual-axis leaders.
              </div>
            ) : (
              topQuadrant.map((pt) => {
                const ct = resolveCompetitionTheme(pt.competition_code, pt.competition_name);
                return (
                  <button
                    key={pt.player_id}
                    onClick={() => onOpenPlayer(pt.player_id, pt.competition_code)}
                    className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs transition-colors hover:bg-white/[0.03]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full"
                          style={{ backgroundColor: ct.accent }}
                        />
                        <span className="truncate font-medium text-zinc-100">
                          {pt.player_name}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate font-mono-num text-[10px] text-zinc-500">
                        {pt.position} · {pt.team_name} · {ct.shortLabel}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 font-mono-num text-[11px]">
                      <div className="text-right">
                        <div className="font-semibold text-zinc-100">
                          {pt.x.toFixed(2)} / {pt.y.toFixed(2)}
                        </div>
                        <div className="text-[10px] text-zinc-500">{pt.minutes}&apos;</div>
                      </div>
                      <ArrowUpRight className="h-3.5 w-3.5 text-zinc-500" />
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
