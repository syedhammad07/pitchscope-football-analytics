import {
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
} from "recharts";
import type { ExpectationsResponse } from "../types/api";

function ordinal(n: number): string {
  const r = Math.round(n);
  const mod100 = r % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${r}th`;
  switch (r % 10) {
    case 1:
      return `${r}st`;
    case 2:
      return `${r}nd`;
    case 3:
      return `${r}rd`;
    default:
      return `${r}th`;
  }
}

export function ExpectationsPanel({ data }: { data: ExpectationsResponse }) {
  const badgeColor =
    data.classification === "OVERPERFORMING"
      ? "theme-accent-pill"
      : data.classification === "UNDERPERFORMING"
        ? "text-[#fb7185] border-[#fb7185]/30 bg-[#fb7185]/10"
        : "text-zinc-200 border-white/15 bg-white/[0.05]";

  const radarData = data.metric_percentiles.map((m) => ({
    axis: m.label.replace(" / 90", "").replace(" %", ""),
    percentile: m.percentile,
    value: m.value,
  }));

  return (
    <div className="space-y-6">
      {/* Top Verdict Masthead */}
      <div className="grid grid-cols-1 divide-y divide-white/[0.08] rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] lg:grid-cols-12 lg:divide-x lg:divide-y-0">
        <div className="p-5 lg:col-span-5">
          <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
            Performance vs Expectations Verdict
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-3">
            <span
              className={`rounded border px-2.5 py-1 font-mono-num text-xs font-semibold tracking-wider ${badgeColor}`}
            >
              {data.classification}
            </span>
            <span className="font-mono-num text-xs text-zinc-400">
              Confidence: <strong className="text-zinc-200">{data.sample_confidence.tier}</strong> (
              {data.sample_confidence.minutes}&apos;)
            </span>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-zinc-400">{data.rationale}</p>
        </div>

        <div className="flex flex-col justify-center p-5 lg:col-span-3">
          <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
            Composite Positional Percentile
          </div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-display text-5xl font-bold text-zinc-50">
              {data.composite_percentile !== null ? data.composite_percentile.toFixed(1) : "—"}
            </span>
            <span className="font-mono-num text-xs text-zinc-500">/ 100</span>
          </div>
          <div className="mt-2 text-[11px] text-zinc-500">
            {data.cohort.peer_count} {data.position_evaluated} peers · {data.cohort.scope}
          </div>
        </div>

        <div className="p-5 lg:col-span-4">
          <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
            Sustainability & Variance Check
          </div>
          <ul className="mt-2 space-y-1.5 text-xs leading-relaxed text-zinc-300">
            {data.sustainability.map((s, idx) => (
              <li key={idx} className="flex gap-2">
                <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-[var(--theme-accent)]" />
                <span>{s}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Expected vs Actual Split */}
      {data.expected_vs_actual.length > 0 && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {data.expected_vs_actual.map((item) => (
            <div
              key={item.metric}
              className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-4"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-zinc-200">{item.metric}</span>
                <span
                  className={`font-mono-num font-semibold ${
                    item.delta > 0
                      ? "text-[var(--theme-accent)]"
                      : item.delta < 0
                        ? "text-[#fb7185]"
                        : "text-zinc-300"
                  }`}
                >
                  {item.delta > 0 ? "+" : ""}
                  {item.delta.toFixed(2)}
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-4 font-mono-num text-xs text-zinc-400">
                <span>
                  Actual: <strong className="text-zinc-100">{item.actual}</strong>
                </span>
                <span>
                  Expected: <strong className="text-zinc-100">{item.expected}</strong>
                </span>
              </div>
              <p className="mt-2 text-[11px] text-zinc-500">{item.interpretation}</p>
            </div>
          ))}
        </div>
      )}

      {/* Asymmetric Radar + Percentile Ledger */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5 xl:col-span-5">
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
              {data.position_label} Percentile Radar
            </h3>
            <span className="font-mono-num text-[10px] text-zinc-500">0–100 PEER SCALE</span>
          </div>
          <div className="h-[320px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <RadarChart data={radarData} outerRadius="72%">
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
                    borderColor: "rgba(255,255,255,0.15)",
                    borderRadius: "8px",
                    fontSize: "11px",
                  }}
                />
                <Radar
                  name={data.player_name}
                  dataKey="percentile"
                  stroke="var(--theme-accent)"
                  strokeWidth={2}
                  fill="var(--theme-accent)"
                  fillOpacity={0.18}
                />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="overflow-hidden rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] xl:col-span-7">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3 text-xs">
            <span className="font-semibold uppercase tracking-wider text-zinc-200">
              Positional Benchmark Breakdown
            </span>
            <span className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
              Player · Median · Pct
            </span>
          </div>
          <div className="divide-y divide-white/[0.06]">
            {data.metric_percentiles.map((m) => {
              const barColor =
                m.percentile >= 75
                  ? "var(--theme-accent)"
                  : m.percentile >= 45
                    ? "#38bdf8"
                    : "#fb7185";
              return (
                <div
                  key={m.key}
                  className="grid grid-cols-12 items-center gap-2 px-4 py-3 text-xs hover:bg-white/[0.02]"
                >
                  <div className="col-span-4 truncate font-medium text-zinc-200">{m.label}</div>
                  <div className="relative col-span-4 flex items-center">
                    <div className="relative h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
                      <div
                        className="h-full rounded-full"
                        style={{ width: `${m.percentile}%`, backgroundColor: barColor }}
                      />
                    </div>
                    {/* 50th percentile median tick */}
                    <span className="pointer-events-none absolute left-1/2 h-3.5 w-px bg-white/30" />
                  </div>
                  <div className="col-span-1 text-right font-mono-num font-semibold text-zinc-100">
                    {m.value.toFixed(2)}
                  </div>
                  <div className="col-span-1 text-right font-mono-num text-[11px] text-zinc-500">
                    {m.peer_median.toFixed(2)}
                  </div>
                  <div
                    className="col-span-2 text-right font-mono-num font-semibold"
                    style={{ color: barColor }}
                  >
                    {ordinal(m.percentile)}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Strengths & Weaknesses */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]">
          <div className="border-b border-white/[0.07] px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[var(--theme-accent)]">
            Statistically Evident Strengths (≥ 72nd Pct)
          </div>
          <div className="divide-y divide-white/[0.06] text-xs">
            {data.strengths.length === 0 ? (
              <div className="px-4 py-5 text-zinc-500">
                No measured positional metric reached the 72nd percentile threshold.
              </div>
            ) : (
              data.strengths.map((s) => (
                <div key={s.metric} className="px-4 py-3">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-zinc-100">{s.metric}</span>
                    <span className="font-mono-num font-semibold text-[var(--theme-accent)]">
                      {s.percentile.toFixed(0)}th pct
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-zinc-400">{s.evidence}</p>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]">
          <div className="border-b border-white/[0.07] px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[#fb7185]">
            Watch Areas & Weaknesses (≤ 35th Pct)
          </div>
          <div className="divide-y divide-white/[0.06] text-xs">
            {data.weaknesses.length === 0 ? (
              <div className="px-4 py-5 text-zinc-400">
                No evaluated metric dropped below the 35th positional percentile in this cohort.
              </div>
            ) : (
              data.weaknesses.map((w) => (
                <div key={w.metric} className="px-4 py-3">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-zinc-100">{w.metric}</span>
                    <span className="font-mono-num font-semibold text-[#fb7185]">
                      {w.percentile.toFixed(0)}th pct
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-zinc-400">{w.evidence}</p>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
