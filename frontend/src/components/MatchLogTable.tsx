import { Activity } from "lucide-react";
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
import type { MatchLogItem } from "../types/api";

interface MatchLogTableProps {
  matches: MatchLogItem[];
  selectedMatchId: number | null;
  onSelectMatch: (matchId: number | null) => void;
  onOpenMatchStory?: (matchId: number) => void;
}

export function MatchLogTable({
  matches,
  selectedMatchId,
  onSelectMatch,
  onOpenMatchStory,
}: MatchLogTableProps) {
  const chartData = [...matches]
    .reverse()
    .map((m, idx) => ({
      idx: idx + 1,
      label: m.opponent_name ? m.opponent_name.slice(0, 10) : `M${idx + 1}`,
      xg: Number((m.xg ?? 0).toFixed(2)),
      xa: Number((m.xa ?? 0).toFixed(2)),
      goals: m.goals ?? 0,
    }));

  return (
    <div className="space-y-6">
      {/* Minimal Editorial Match-by-Match xG Bars + xA / Goals Overlay */}
      <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
              Match-by-Match Output Trajectory
            </h3>
            <p className="mt-0.5 text-[11px] text-zinc-500">
              {matches.length} appearances · Bars show xG, lime markers show Goals, sky line shows xA
            </p>
          </div>
          {selectedMatchId !== null && (
            <button
              onClick={() => onSelectMatch(null)}
              className="rounded border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-white/[0.08]"
            >
              Reset match filter
            </button>
          )}
        </div>

        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={chartData} margin={{ top: 6, right: 12, left: -16, bottom: 0 }}>
              <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
              <XAxis
                dataKey="label"
                tick={{ fill: "#71717a", fontSize: 10 }}
                axisLine={{ stroke: "rgba(255,255,255,0.08)" }}
                tickLine={false}
                interval="preserveStartEnd"
              />
              <YAxis
                tick={{ fill: "#71717a", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#09090b",
                  borderColor: "rgba(255,255,255,0.14)",
                  borderRadius: "8px",
                  fontSize: "11px",
                }}
              />
              <Bar dataKey="xg" name="xG" fill="rgba(255,255,255,0.16)" radius={[3, 3, 0, 0]} maxBarSize={20} />
              <Line type="monotone" dataKey="xa" name="xA" stroke="#38bdf8" strokeWidth={1.75} dot={false} />
              <Line
                type="monotone"
                dataKey="goals"
                name="Goals"
                stroke="var(--theme-accent)"
                strokeWidth={1.75}
                dot={{ r: 3, fill: "var(--theme-accent)", strokeWidth: 0 }}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Stripe-Inspired Hairline Data Table */}
      <div className="overflow-hidden rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3 text-xs">
          <span className="font-semibold uppercase tracking-wider text-zinc-200">
            Appearance Ledger
          </span>
          <span className="text-[11px] text-zinc-500">Click a match row to inspect its shotmap</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-white/[0.07] bg-[var(--theme-surface-2)] font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
              <tr>
                <th className="px-4 py-2.5">Date</th>
                <th className="px-4 py-2.5">Opponent</th>
                <th className="px-3 py-2.5">Venue</th>
                <th className="px-3 py-2.5">Role</th>
                <th className="px-3 py-2.5 text-right">Min</th>
                <th className="px-3 py-2.5 text-right">G</th>
                <th className="px-3 py-2.5 text-right">A</th>
                <th className="px-3 py-2.5 text-right">Sh</th>
                <th className="px-3 py-2.5 text-right">KP</th>
                <th className="px-3 py-2.5 text-right">xG</th>
                <th className="px-3 py-2.5 text-right">xA</th>
                {onOpenMatchStory && <th className="px-4 py-2.5 text-right">Telemetry</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {matches.map((m) => {
                const isSelected = selectedMatchId === m.match_id;
                return (
                  <tr
                    key={m.match_id}
                    onClick={() => onSelectMatch(isSelected ? null : m.match_id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? "bg-[var(--theme-accent-soft)]" : "hover:bg-white/[0.03]"
                    }`}
                  >
                    <td className="font-mono-num px-4 py-2.5 text-zinc-500">
                      {m.match_date ? m.match_date.slice(0, 10) : "—"}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-zinc-100">
                      {m.opponent_name ?? `${m.home_team} vs ${m.away_team}`}
                      {m.home_goals !== null && m.away_goals !== null && (
                        <span className="ml-2 font-mono-num text-[11px] text-zinc-500">
                          {m.home_goals}–{m.away_goals}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-zinc-400">{m.venue ?? "—"}</td>
                    <td className="px-3 py-2.5 font-mono-num text-[11px] text-zinc-400">
                      {m.canonical_position ?? "—"}
                    </td>
                    <td className="font-mono-num px-3 py-2.5 text-right text-zinc-300">
                      {m.minutes ?? "—"}&apos;
                    </td>
                    <td
                      className={`font-mono-num px-3 py-2.5 text-right font-semibold ${
                        (m.goals ?? 0) > 0 ? "text-[var(--theme-accent)]" : "text-zinc-600"
                      }`}
                    >
                      {m.goals ?? 0}
                    </td>
                    <td
                      className={`font-mono-num px-3 py-2.5 text-right font-medium ${
                        (m.assists ?? 0) > 0 ? "text-[#38bdf8]" : "text-zinc-600"
                      }`}
                    >
                      {m.assists ?? 0}
                    </td>
                    <td className="font-mono-num px-3 py-2.5 text-right text-zinc-300">{m.shots ?? 0}</td>
                    <td className="font-mono-num px-3 py-2.5 text-right text-zinc-400">{m.key_passes ?? 0}</td>
                    <td className="font-mono-num px-3 py-2.5 text-right text-zinc-200">
                      {m.xg !== null ? m.xg.toFixed(2) : "—"}
                    </td>
                    <td className="font-mono-num px-3 py-2.5 text-right text-zinc-300">
                      {m.xa !== null ? m.xa.toFixed(2) : "—"}
                    </td>
                    {onOpenMatchStory && (
                      <td className="px-4 py-2.5 text-right">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            onOpenMatchStory(m.match_id);
                          }}
                          className="inline-flex items-center gap-1 rounded border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono-num text-[10px] font-medium text-zinc-300 hover:border-[var(--theme-accent-border)] hover:text-[var(--theme-accent)]"
                        >
                          <Activity className="h-3 w-3" />
                          Story
                        </button>
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
