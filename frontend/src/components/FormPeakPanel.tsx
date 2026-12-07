import {
  Bar,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { FormPeakResponse } from "../types/api";

interface FormPeakPanelProps {
  data: FormPeakResponse | null;
  windowSize: number;
  onWindowChange: (w: number) => void;
  onSelectSeason: (seasonYear: number) => void;
}

export function FormPeakPanel({
  data,
  windowSize,
  onWindowChange,
  onSelectSeason,
}: FormPeakPanelProps) {
  if (!data) {
    return (
      <div className="py-16 text-center font-mono-num text-xs text-zinc-500">
        LOADING FORM & CAREER PEAK TELEMETRY...
      </div>
    );
  }

  const { form, career_peak: peak, rolling_series: series, timeline } = data;
  const formColor =
    form.classification.includes("Excellent") || form.classification.includes("Good")
      ? "theme-accent-pill"
      : form.classification.includes("Poor") || form.classification.includes("Below")
        ? "text-[#fb7185] border-[#fb7185]/30 bg-[#fb7185]/10"
        : "text-zinc-200 border-white/15 bg-white/[0.05]";

  return (
    <div className="space-y-6">
      {/* Form Selector & Classification Strip */}
      <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
              Current Form Tracker · {data.position_label}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <span
                className={`rounded border px-2.5 py-1 font-mono-num text-xs font-semibold ${formColor}`}
              >
                {form.classification.toUpperCase()}
              </span>
              {form.vs_season_pct !== null && (
                <span className="font-mono-num text-xs text-zinc-300">
                  {form.vs_season_pct >= 0 ? "+" : ""}
                  {form.vs_season_pct}% vs season avg
                </span>
              )}
              {form.vs_previous_window_pct !== null && (
                <span className="font-mono-num text-xs text-zinc-500">
                  ({form.vs_previous_window_pct >= 0 ? "+" : ""}
                  {form.vs_previous_window_pct}% vs prior {form.actual_window})
                </span>
              )}
            </div>
            <p className="mt-2 text-xs text-zinc-400">{form.note}</p>
          </div>

          <div className="inline-flex rounded-md border border-[var(--theme-border)] bg-[var(--theme-canvas)] p-0.5 text-xs">
            {[5, 10, 15, 20].map((w) => (
              <button
                key={w}
                onClick={() => onWindowChange(w)}
                className={`rounded px-3 py-1 font-mono-num text-[11px] font-medium transition-colors ${
                  windowSize === w
                    ? "bg-[var(--theme-accent)] text-[var(--theme-accent-ink)]"
                    : "text-zinc-400 hover:text-zinc-100"
                }`}
              >
                Last {w}
              </button>
            ))}
          </div>
        </div>

        {/* Window Comparison Strip */}
        <div className="mt-5 grid grid-cols-2 divide-x divide-white/[0.08] border-t border-white/[0.07] pt-4 sm:grid-cols-4">
          <div className="pr-4">
            <div className="text-[11px] text-zinc-500">Recent {form.actual_window} Matches</div>
            <div className="font-display font-mono-num mt-0.5 text-2xl font-bold text-[var(--theme-accent)]">
              {form.recent.index_avg ?? "—"}
            </div>
            <div className="font-mono-num text-[10px] text-zinc-500">
              {form.recent.minutes}&apos; · {form.recent.goals ?? 0}G {form.recent.assists ?? 0}A
            </div>
          </div>
          <div className="px-4">
            <div className="text-[11px] text-zinc-500">Season Average</div>
            <div className="font-display font-mono-num mt-0.5 text-2xl font-bold text-zinc-100">
              {form.season_average.index_avg ?? "—"}
            </div>
            <div className="font-mono-num text-[10px] text-zinc-500">
              {form.season_average.matches} apps · {form.season_average.minutes}&apos;
            </div>
          </div>
          <div className="px-4">
            <div className="text-[11px] text-zinc-500">Prior {form.actual_window} Window</div>
            <div className="font-display font-mono-num mt-0.5 text-2xl font-bold text-zinc-300">
              {form.previous_window?.index_avg ?? "—"}
            </div>
            <div className="font-mono-num text-[10px] text-zinc-500">
              {form.previous_window ? `${form.previous_window.minutes}'` : "Insufficient sample"}
            </div>
          </div>
          <div className="pl-4">
            <div className="text-[11px] text-zinc-500">Home / Away Split</div>
            <div className="font-display font-mono-num mt-0.5 text-2xl font-bold text-zinc-100">
              {form.venue_split.home_index ?? "—"} / {form.venue_split.away_index ?? "—"}
            </div>
            <div className="font-mono-num text-[10px] text-zinc-500">
              {form.venue_split.home_matches}H · {form.venue_split.away_matches}A
            </div>
          </div>
        </div>
      </div>

      {/* Rolling Positional Form Chart */}
      {series.length > 0 && (
        <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
              Rolling 5-Match Positional Performance Index
            </h3>
            <span className="font-mono-num text-[10px] text-zinc-500">
              {series.length} chronological matches
            </span>
          </div>
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={series} margin={{ top: 6, right: 12, left: -16, bottom: 0 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                <XAxis
                  dataKey="date"
                  tick={{ fill: "#71717a", fontSize: 10 }}
                  axisLine={{ stroke: "rgba(255,255,255,0.08)" }}
                  tickLine={false}
                  interval="preserveStartEnd"
                />
                <YAxis tick={{ fill: "#71717a", fontSize: 10 }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#09090b",
                    borderColor: "rgba(255,255,255,0.14)",
                    borderRadius: "8px",
                    fontSize: "11px",
                  }}
                />
                <Bar
                  dataKey="match_index"
                  name="Match Index"
                  fill="rgba(255,255,255,0.12)"
                  radius={[3, 3, 0, 0]}
                  maxBarSize={18}
                />
                <Line
                  type="monotone"
                  dataKey="rolling_5_index"
                  name="5-Match Rolling Avg"
                  stroke="var(--theme-accent)"
                  strokeWidth={2}
                  dot={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      {/* Career Peak Stretches & Peak vs Current Table */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="space-y-4 xl:col-span-5">
          <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5">
            <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
              Development Trajectory
            </div>
            <div className="font-display mt-1.5 text-xl font-bold text-zinc-100">
              {peak.trajectory.stage}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              {peak.trajectory.explanation}
            </p>
            <p className="mt-3 border-t border-white/[0.07] pt-3 text-[11px] text-zinc-500">
              {peak.coverage_note}
            </p>
          </div>

          <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]">
            <div className="border-b border-white/[0.07] px-4 py-3 text-xs font-semibold uppercase tracking-wider text-zinc-200">
              Peak Performance Stretches
            </div>
            <div className="divide-y divide-white/[0.06] text-xs">
              {[
                { label: "Best 5-Match Stretch", item: peak.best_5_match_stretch },
                { label: "Best 10-Match Stretch", item: peak.best_10_match_stretch },
                { label: "Best 20-Match Stretch", item: peak.best_20_match_stretch },
              ].map(({ label, item }) => (
                <div key={label} className="flex items-center justify-between px-4 py-3">
                  <div>
                    <div className="font-medium text-zinc-200">{label}</div>
                    <div className="font-mono-num text-[11px] text-zinc-500">
                      {item ? `${item.date_from ?? ""} → ${item.date_to ?? ""} (${item.minutes}')` : "Insufficient match count"}
                    </div>
                  </div>
                  <div className="font-mono-num text-right">
                    <span className="text-sm font-semibold text-[var(--theme-accent)]">
                      {item?.index_avg ?? "—"}
                    </span>
                    {item && (
                      <div className="text-[10px] text-zinc-500">
                        {item.goals ?? 0}G · {item.assists ?? 0}A
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Peak vs Current Season Table */}
        <div className="overflow-hidden rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] xl:col-span-7">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3 text-xs">
            <span className="font-semibold uppercase tracking-wider text-zinc-200">
              Career Peak vs Current Season
            </span>
            {peak.best_season && (
              <span className="font-mono-num text-[10px] text-zinc-400">
                Peak: {peak.best_season.season_label} ({peak.best_season.competition_name})
              </span>
            )}
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/[0.07] bg-[var(--theme-surface-2)] font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
                <tr>
                  <th className="px-4 py-2.5">Metric</th>
                  <th className="px-3 py-2.5 text-right">Recorded Peak</th>
                  <th className="px-3 py-2.5 text-right">Current</th>
                  <th className="px-4 py-2.5 text-right">Difference</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {peak.peak_vs_current.map((row) => (
                  <tr key={row.metric} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-2.5 font-medium text-zinc-200">{row.metric}</td>
                    <td className="font-mono-num px-3 py-2.5 text-right text-zinc-300">
                      {row.career_peak !== null ? row.career_peak.toFixed(2) : "—"}
                    </td>
                    <td className="font-mono-num px-3 py-2.5 text-right font-semibold text-zinc-100">
                      {row.current_season !== null ? row.current_season.toFixed(2) : "—"}
                    </td>
                    <td
                      className={`font-mono-num px-4 py-2.5 text-right font-semibold ${
                        row.difference === null
                          ? "text-zinc-600"
                          : row.difference >= 0
                            ? "text-[var(--theme-accent)]"
                            : "text-[#fb7185]"
                      }`}
                    >
                      {row.difference !== null
                        ? `${row.difference >= 0 ? "+" : ""}${row.difference.toFixed(2)}`
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Interactive Career Timeline */}
      <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
            Interactive Career Timeline
          </h3>
          <span className="text-[11px] text-zinc-500">Click any archived season to open its dashboard</span>
        </div>
        <div className="relative space-y-4 border-l border-white/[0.1] pl-5">
          {timeline.map((ev, idx) => (
            <div key={idx} className="relative">
              <span
                className={`absolute -left-[25px] top-1.5 h-2.5 w-2.5 rounded-full border ${
                  ev.is_peak
                    ? "border-[var(--theme-accent)] bg-[var(--theme-accent)]"
                    : ev.type === "transfer"
                      ? "border-[#38bdf8] bg-[var(--theme-canvas)]"
                      : "border-zinc-500 bg-[var(--theme-canvas)]"
                }`}
              />
              <div
                onClick={() => ev.type === "season" && onSelectSeason(ev.season_year)}
                className={`rounded-md border border-white/[0.06] bg-[var(--theme-surface-2)] p-3.5 transition-colors ${
                  ev.type === "season" ? "cursor-pointer hover:border-white/20" : ""
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num text-[11px] text-zinc-500">
                      {ev.date.slice(0, 10)}
                    </span>
                    <span className="text-xs font-semibold text-zinc-100">{ev.title}</span>
                    {ev.is_peak && (
                      <span className="rounded bg-[var(--theme-accent-soft)] px-1.5 py-0.5 font-mono-num text-[10px] font-semibold text-[var(--theme-accent)]">
                        PEAK
                      </span>
                    )}
                  </div>
                  {ev.club && <span className="text-xs text-zinc-400">{ev.club}</span>}
                </div>
                <div className="mt-1 font-mono-num text-[11px] text-zinc-400">{ev.details}</div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
