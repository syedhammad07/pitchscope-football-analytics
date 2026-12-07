import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { CompetitionTheme } from "../theme/competitionThemes";
import type { ContextAdjustedResponse } from "../types/api";

interface ContextAdjustedPanelProps {
  data: ContextAdjustedResponse | null;
  loading: boolean;
  theme: CompetitionTheme;
}

const STATE_COLORS: Record<string, string> = {
  Drawing: "#e4e4e7",
  Leading: "#22c55e",
  Trailing: "#fb7185",
};

export function ContextAdjustedPanel({
  data,
  loading,
  theme,
}: ContextAdjustedPanelProps) {
  if (loading && !data) {
    return (
      <div className="py-16 text-center font-mono-num text-xs text-zinc-500">
        COMPUTING POSSESSION-ADJUSTED (PADJ) &amp; GAME-STATE SPLITS...
      </div>
    );
  }

  if (!data || !data.padj || !data.game_states) {
    return (
      <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-6 text-xs text-zinc-400">
        No match-level pass-share or goal-timeline data available for this player/season scope.
      </div>
    );
  }

  const padj = data.padj;
  const states = data.game_states.states;
  const tiRow = padj.metrics.find((m) => m.key === "tackles_plus_interceptions");
  const pressuresRow = padj.metrics.find((m) => m.key === "pressures");

  // Chart data excluding Pressures (which has a much higher 10-25/90 scale) so tackles/ints/clearances/recoveries stay legible
  const defBarData = padj.metrics
    .filter((m) => m.key !== "pressures")
    .map((m) => ({
      name: m.label.replace("Tackles + Interceptions", "Tackles + Int").replace("Ball Recoveries", "Recoveries"),
      Raw: m.raw_per_90 ?? 0,
      PAdj: m.padj_per_90 ?? 0,
    }));

  const stateChartData = states.map((s) => ({
    state: s.state,
    "xG / 90": s.sample_sufficient ? (s.xg_per_90 ?? 0) : 0,
    "xA / 90": s.sample_sufficient ? (s.xa_per_90 ?? 0) : 0,
    "xT / 90": s.sample_sufficient ? (s.xt_per_90 ?? 0) : 0,
    sufficient: s.sample_sufficient,
  }));

  const matchSeriesData = padj.match_series.map((m, idx) => ({
    idx: idx + 1,
    label: m.opponent ? m.opponent.slice(0, 9) : `M${idx + 1}`,
    poss: m.team_possession_pct,
    rawTI: m.raw_tackles_int,
    padjTI: m.padj_tackles_int,
  }));

  return (
    <div className="space-y-6">
      {/* Top 4-Column Context Masthead */}
      <div className="grid grid-cols-1 divide-y divide-[var(--theme-border)] rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        <div className="p-4">
          <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
            Team Pass-Share Possession
          </div>
          <div
            className="font-display font-mono-num mt-1 text-3xl font-bold"
            style={{ color: theme.accent }}
          >
            {padj.avg_team_possession_pct.toFixed(1)}%
          </div>
          <div className="mt-1 font-mono-num text-[10px] text-zinc-500">
            Minutes-weighted across {padj.matches_with_possession} matches
          </div>
        </div>

        <div className="p-4">
          <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
            StatsBomb PAdj Multiplier
          </div>
          <div className="font-display font-mono-num mt-1 text-3xl font-bold text-zinc-100">
            {padj.effective_multiplier.toFixed(2)}×
          </div>
          <div className="mt-1 font-mono-num text-[10px] text-zinc-500">
            Normalized to 50% neutral possession
          </div>
        </div>

        <div className="p-4">
          <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
            PAdj Tackles + Ints / 90
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-display font-mono-num text-3xl font-bold text-zinc-100">
              {tiRow?.padj_per_90 !== null && tiRow?.padj_per_90 !== undefined
                ? tiRow.padj_per_90.toFixed(2)
                : "—"}
            </span>
            {tiRow?.raw_per_90 !== null && tiRow?.raw_per_90 !== undefined && (
              <span className="font-mono-num text-xs text-zinc-400">
                (raw {tiRow.raw_per_90.toFixed(2)})
              </span>
            )}
          </div>
          <div className="mt-1 font-mono-num text-[10px] text-zinc-500">
            PAdj Pressures/90: {pressuresRow?.padj_per_90?.toFixed(2) ?? "—"} (raw{" "}
            {pressuresRow?.raw_per_90?.toFixed(2) ?? "—"})
          </div>
        </div>

        <div className="p-4">
          <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
            Score-State Time Split
          </div>
          <div className="mt-2.5 flex h-2.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
            {states.map((s) => (
              <div
                key={s.state}
                style={{
                  width: `${s.minute_share_pct}%`,
                  backgroundColor: STATE_COLORS[s.state],
                }}
                title={`${s.state}: ${s.minute_share_pct}%`}
              />
            ))}
          </div>
          <div className="mt-2 flex items-center justify-between font-mono-num text-[10px] text-zinc-400">
            {states.map((s) => (
              <span key={s.state} className="inline-flex items-center gap-1">
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: STATE_COLORS[s.state] }}
                />
                {s.state === "Drawing" ? "Draw" : s.state === "Leading" ? "Lead" : "Trail"}{" "}
                {s.minute_share_pct.toFixed(0)}%
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* Deterministic Context Insights */}
      {data.insights.length > 0 && (
        <div className="rounded-lg border border-[var(--theme-accent-border)] bg-[var(--theme-accent-soft)] p-4">
          <div
            className="font-mono-num text-[10px] font-semibold uppercase tracking-widest"
            style={{ color: theme.accent }}
          >
            Context-Adjusted Findings
          </div>
          <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-zinc-200">
            {data.insights.map((ins, i) => (
              <li key={i} className="flex gap-2">
                <span
                  className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: theme.accent }}
                />
                <span>{ins}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Section 1: Raw vs PAdj Defensive Normalization */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5 xl:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                Raw vs PAdj Defensive Output / 90
              </h3>
              <p className="mt-0.5 text-[11px] text-zinc-500">
                Adjusts match-by-match for opponent ball possession time
              </p>
            </div>
          </div>
          <div className="h-[270px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={defBarData}
                layout="vertical"
                margin={{ top: 4, right: 16, left: 10, bottom: 0 }}
              >
                <CartesianGrid stroke="rgba(255,255,255,0.06)" horizontal={false} />
                <XAxis
                  type="number"
                  tick={{ fill: "#71717a", fontSize: 10 }}
                  axisLine={{ stroke: "rgba(255,255,255,0.1)" }}
                  tickLine={false}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  width={95}
                  tick={{ fill: "#d4d4d8", fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#09090b",
                    borderColor: "rgba(255,255,255,0.15)",
                    borderRadius: "8px",
                    fontSize: "11px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Bar dataKey="Raw" fill="rgba(255,255,255,0.24)" radius={[0, 3, 3, 0]} barSize={10} />
                <Bar dataKey="PAdj" fill={theme.accent} radius={[0, 3, 3, 0]} barSize={10} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] xl:col-span-7">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3 text-xs">
            <span className="font-semibold uppercase tracking-wider text-zinc-200">
              Possession-Adjusted Defensive Ledger
            </span>
            <span className="font-mono-num text-[10px] text-zinc-500">
              {data.minutes_analyzed}&apos; · {data.matches_analyzed} matches
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.07] bg-[var(--theme-surface-2)] font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-2.5">Metric</th>
                  <th className="px-3 py-2.5 text-right">Raw Total</th>
                  <th className="px-3 py-2.5 text-right">Raw / 90</th>
                  <th className="px-3 py-2.5 text-right">PAdj / 90</th>
                  <th className="px-3 py-2.5 text-right">Delta / 90</th>
                  <th className="px-4 py-2.5 text-right">Shift</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {padj.metrics.map((m, idx) => (
                  <tr
                    key={m.key}
                    className={idx === 0 ? "bg-white/[0.025] font-medium" : "hover:bg-white/[0.02]"}
                  >
                    <td className="px-4 py-2.5 text-zinc-200">{m.label}</td>
                    <td className="font-mono-num px-3 py-2.5 text-right text-zinc-400">
                      {m.raw_total.toFixed(0)}
                    </td>
                    <td className="font-mono-num px-3 py-2.5 text-right text-zinc-300">
                      {m.raw_per_90 !== null ? m.raw_per_90.toFixed(2) : "—"}
                    </td>
                    <td
                      className="font-mono-num px-3 py-2.5 text-right font-semibold"
                      style={{ color: theme.accent }}
                    >
                      {m.padj_per_90 !== null ? m.padj_per_90.toFixed(2) : "—"}
                    </td>
                    <td className="font-mono-num px-3 py-2.5 text-right text-zinc-300">
                      {m.delta_per_90 !== null
                        ? `${m.delta_per_90 >= 0 ? "+" : ""}${m.delta_per_90.toFixed(2)}`
                        : "—"}
                    </td>
                    <td
                      className={`font-mono-num px-4 py-2.5 text-right font-medium ${
                        (m.pct_shift ?? 0) > 0
                          ? "text-emerald-400"
                          : (m.pct_shift ?? 0) < 0
                            ? "text-[#fb7185]"
                            : "text-zinc-500"
                      }`}
                    >
                      {m.pct_shift !== null
                        ? `${m.pct_shift >= 0 ? "+" : ""}${m.pct_shift.toFixed(1)}%`
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Section 2: Game-State Performance Splits (Drawing vs Leading vs Trailing) */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5 xl:col-span-5">
          <div className="mb-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
              Attacking &amp; Threat Output by Game State
            </h3>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              Per-90 xG, xA, and Expected Threat (xT) when Drawing, Leading, or Trailing (min 25&apos; per state)
            </p>
          </div>
          <div className="h-[250px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stateChartData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis
                  dataKey="state"
                  tick={{ fill: "#d4d4d8", fontSize: 11 }}
                  axisLine={{ stroke: "rgba(255,255,255,0.1)" }}
                  tickLine={false}
                />
                <YAxis
                  tick={{ fill: "#71717a", fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#09090b",
                    borderColor: "rgba(255,255,255,0.15)",
                    borderRadius: "8px",
                    fontSize: "11px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Bar dataKey="xG / 90" fill={theme.accent} radius={[3, 3, 0, 0]} maxBarSize={24} />
                <Bar dataKey="xA / 90" fill={theme.secondary} radius={[3, 3, 0, 0]} maxBarSize={24} />
                <Bar dataKey="xT / 90" fill="#a78bfa" radius={[3, 3, 0, 0]} maxBarSize={24} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] xl:col-span-7">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3 text-xs">
            <span className="font-semibold uppercase tracking-wider text-zinc-200">
              Game-State Split Telemetry (Scoreline Strictly Prior to Action)
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.07] bg-[var(--theme-surface-2)] font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-2.5">State</th>
                  <th className="px-3 py-2.5 text-right">Est. Mins</th>
                  <th className="px-3 py-2.5 text-right">G / Sh</th>
                  <th className="px-3 py-2.5 text-right">xG (p90)</th>
                  <th className="px-3 py-2.5 text-right">xA (p90)</th>
                  <th className="px-3 py-2.5 text-right">Prog / 90</th>
                  <th className="px-3 py-2.5 text-right">xT / 90</th>
                  <th className="px-4 py-2.5 text-right">Def / 90</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {states.map((s) => (
                  <tr key={s.state} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-2 font-semibold text-zinc-100">
                        <span
                          className="h-2 w-2 rounded-full"
                          style={{ backgroundColor: STATE_COLORS[s.state] }}
                        />
                        {s.state}
                      </span>
                    </td>
                    <td className="font-mono-num px-3 py-3 text-right text-zinc-300">
                      {s.est_minutes.toFixed(0)}&apos;{" "}
                      <span className="text-[10px] text-zinc-500">({s.minute_share_pct}%)</span>
                    </td>
                    <td className="font-mono-num px-3 py-3 text-right text-zinc-200">
                      {s.goals} / {s.shots}
                    </td>
                    <td className="font-mono-num px-3 py-3 text-right text-zinc-200">
                      {s.xg.toFixed(2)}{" "}
                      <span className="text-[10px] text-zinc-500">
                        ({s.xg_per_90 !== null ? s.xg_per_90.toFixed(2) : "<25'"})
                      </span>
                    </td>
                    <td className="font-mono-num px-3 py-3 text-right text-zinc-300">
                      {s.xa.toFixed(2)}{" "}
                      <span className="text-[10px] text-zinc-500">
                        ({s.xa_per_90 !== null ? s.xa_per_90.toFixed(2) : "<25'"})
                      </span>
                    </td>
                    <td className="font-mono-num px-3 py-3 text-right text-zinc-200">
                      {s.progressive_per_90 !== null ? s.progressive_per_90.toFixed(2) : "—"}
                    </td>
                    <td
                      className="font-mono-num px-3 py-3 text-right font-semibold"
                      style={{ color: theme.accent }}
                    >
                      {s.xt_per_90 !== null ? `+${s.xt_per_90.toFixed(3)}` : "—"}
                    </td>
                    <td className="font-mono-num px-4 py-3 text-right text-zinc-300">
                      {s.defensive_per_90 !== null ? s.defensive_per_90.toFixed(2) : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Section 3: Match-by-Match Possession % vs Raw & PAdj Defensive Output */}
      {matchSeriesData.length > 1 && (
        <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                Match-by-Match Possession Context vs Defensive Load
              </h3>
              <p className="mt-0.5 text-[11px] text-zinc-500">
                Shows how each fixture&apos;s team pass-share % scales Tackles + Interceptions relative to the 50% baseline
              </p>
            </div>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={matchSeriesData} margin={{ top: 8, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "#71717a", fontSize: 10 }}
                  axisLine={{ stroke: "rgba(255,255,255,0.08)" }}
                  tickLine={false}
                  interval="preserveStartEnd"
                />
                <YAxis
                  yAxisId="left"
                  tick={{ fill: "#71717a", fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  domain={[20, 85]}
                  tickFormatter={(v) => `${v}%`}
                  tick={{ fill: "#71717a", fontSize: 10 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#09090b",
                    borderColor: "rgba(255,255,255,0.15)",
                    borderRadius: "8px",
                    fontSize: "11px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <ReferenceLine yAxisId="right" y={50} stroke="rgba(255,255,255,0.2)" strokeDasharray="3 3" />
                <Bar
                  yAxisId="left"
                  dataKey="rawTI"
                  name="Raw Tkl+Int"
                  fill="rgba(255,255,255,0.22)"
                  radius={[2, 2, 0, 0]}
                  maxBarSize={14}
                />
                <Bar
                  yAxisId="left"
                  dataKey="padjTI"
                  name="PAdj Tkl+Int"
                  fill={theme.accent}
                  radius={[2, 2, 0, 0]}
                  maxBarSize={14}
                />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="poss"
                  name="Team Possession %"
                  stroke={theme.secondary}
                  strokeWidth={1.8}
                  dot={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Methodology & Limitations Footer */}
      <div className="rounded-lg border border-white/[0.07] bg-[var(--theme-surface-2)] p-4">
        <div className="font-mono-num text-[10px] font-semibold uppercase tracking-widest text-zinc-400">
          Methodology &amp; Statistical Disclosure · {padj.formula}
        </div>
        <ul className="mt-2 space-y-1 text-[11px] leading-relaxed text-zinc-500">
          {data.methodology_notes.map((n, i) => (
            <li key={i}>• {n}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
