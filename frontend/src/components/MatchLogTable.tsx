import {
  CartesianGrid,
  Line,
  LineChart,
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
}

export function MatchLogTable({
  matches,
  selectedMatchId,
  onSelectMatch,
}: MatchLogTableProps) {
  const chartData = [...matches]
    .reverse()
    .map((m, idx) => ({
      idx: idx + 1,
      label: m.opponent_name ? m.opponent_name.slice(0, 12) : `M${idx + 1}`,
      date: m.match_date ? m.match_date.slice(0, 10) : "",
      xg: Number((m.xg ?? 0).toFixed(2)),
      xa: Number((m.xa ?? 0).toFixed(2)),
      goals: m.goals ?? 0,
      minutes: m.minutes ?? 0,
    }));

  return (
    <div className="space-y-4">
      {/* Match-by-Match xG & xA Trend */}
      <div className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-5">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
              Match-by-Match xG & xA Trend
            </h3>
            <p className="text-xs text-slate-400">
              Chronological match output ({matches.length} appearances). Click any row below to filter the shotmap to that match.
            </p>
          </div>
          {selectedMatchId !== null && (
            <button
              onClick={() => onSelectMatch(null)}
              className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 text-xs font-medium text-emerald-300 hover:bg-emerald-500/20"
            >
              Clear Match Filter
            </button>
          )}
        </div>

        <div className="h-56 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={chartData} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
              <CartesianGrid stroke="#1e293b" strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fill: "#94a3b8", fontSize: 10 }} interval="preserveStartEnd" />
              <YAxis tick={{ fill: "#94a3b8", fontSize: 11 }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#020617",
                  borderColor: "#334155",
                  borderRadius: "10px",
                  fontSize: "12px",
                }}
              />
              <Line type="monotone" dataKey="xg" name="xG" stroke="#10b981" strokeWidth={2} dot={{ r: 3 }} />
              <Line type="monotone" dataKey="xa" name="xA" stroke="#38bdf8" strokeWidth={2} dot={{ r: 2.5 }} />
              <Line type="monotone" dataKey="goals" name="Goals" stroke="#f59e0b" strokeWidth={1.6} strokeDasharray="4 4" dot={{ r: 2.5 }} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Match Log Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-800/90 bg-slate-900/50">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 bg-slate-950/70 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Opponent</th>
                <th className="px-3 py-3">Venue</th>
                <th className="px-3 py-3">Pos</th>
                <th className="px-3 py-3 text-right">Min</th>
                <th className="px-3 py-3 text-right">G</th>
                <th className="px-3 py-3 text-right">A</th>
                <th className="px-3 py-3 text-right">Sh</th>
                <th className="px-3 py-3 text-right">KP</th>
                <th className="px-3 py-3 text-right">xG</th>
                <th className="px-3 py-3 text-right">xA</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60">
              {matches.map((m) => {
                const isSelected = selectedMatchId === m.match_id;
                return (
                  <tr
                    key={m.match_id}
                    onClick={() => onSelectMatch(isSelected ? null : m.match_id)}
                    className={`cursor-pointer transition-colors ${
                      isSelected ? "bg-emerald-500/15" : "hover:bg-slate-800/40"
                    }`}
                  >
                    <td className="font-mono-num px-4 py-2.5 text-slate-400">
                      {m.match_date ? m.match_date.slice(0, 10) : "—"}
                    </td>
                    <td className="px-4 py-2.5 font-medium text-slate-100">
                      {m.opponent_name ?? `${m.home_team} vs ${m.away_team}`}
                      {m.home_goals !== null && m.away_goals !== null && (
                        <span className="ml-2 font-mono-num text-[11px] text-slate-500">
                          ({m.home_goals}-{m.away_goals})
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-slate-400">{m.venue ?? "—"}</td>
                    <td className="px-3 py-2.5">
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono-num text-[10px] text-slate-300">
                        {m.canonical_position ?? m.position_played ?? "—"}
                      </span>
                    </td>
                    <td className="font-mono-num px-3 py-2.5 text-right text-slate-300">{m.minutes ?? "—"}</td>
                    <td className="font-mono-num px-3 py-2.5 text-right font-semibold text-emerald-400">
                      {m.goals ?? 0}
                    </td>
                    <td className="font-mono-num px-3 py-2.5 text-right text-sky-400">{m.assists ?? 0}</td>
                    <td className="font-mono-num px-3 py-2.5 text-right text-slate-300">{m.shots ?? 0}</td>
                    <td className="font-mono-num px-3 py-2.5 text-right text-slate-300">{m.key_passes ?? 0}</td>
                    <td className="font-mono-num px-3 py-2.5 text-right text-slate-200">
                      {m.xg !== null ? m.xg.toFixed(2) : "—"}
                    </td>
                    <td className="font-mono-num px-3 py-2.5 text-right text-slate-200">
                      {m.xa !== null ? m.xa.toFixed(2) : "—"}
                    </td>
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
