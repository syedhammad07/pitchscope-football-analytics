import { useEffect, useState } from "react";
import { X } from "lucide-react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api/client";
import type { CompetitionTheme } from "../theme/competitionThemes";
import type { MatchStoryResponse } from "../types/api";

interface MatchStoryModalProps {
  matchId: number | null;
  onClose: () => void;
  onOpenPlayer?: (playerId: number) => void;
  theme: CompetitionTheme;
}

export function MatchStoryModal({
  matchId,
  onClose,
  onOpenPlayer,
  theme,
}: MatchStoryModalProps) {
  const [story, setStory] = useState<MatchStoryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hoveredShot, setHoveredShot] = useState<MatchStoryResponse["shots"][number] | null>(null);
  const [netSide, setNetSide] = useState<"home" | "away">("home");

  useEffect(() => {
    if (matchId === null) return;
    setLoading(true);
    setError(null);
    setStory(null);
    api
      .getMatchStory(matchId)
      .then(setStory)
      .catch((err) => setError(String(err)))
      .finally(() => setLoading(false));
  }, [matchId]);

  useEffect(() => {
    if (matchId === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [matchId, onClose]);

  if (matchId === null) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-[var(--theme-border)] bg-[var(--theme-canvas)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top Modal Header */}
        <div className="flex items-center justify-between border-b border-[var(--theme-border)] bg-[var(--theme-surface)] px-5 py-3.5">
          <div>
            <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
              Match Telemetry Sheet · Cumulative xG Race & Dual-Team Shotmap
            </div>
            {story && (
              <div className="mt-1 flex flex-wrap items-center gap-2.5 text-sm font-semibold text-zinc-100">
                <span style={{ color: theme.accent }}>{story.home_team}</span>
                <span className="font-display font-mono-num text-lg font-bold text-white">
                  {story.home_goals ?? "—"} – {story.away_goals ?? "—"}
                </span>
                <span style={{ color: theme.secondary }}>{story.away_team}</span>
                {story.match_date && (
                  <span className="font-mono-num text-[11px] font-normal text-zinc-500">
                    · {story.match_date.slice(0, 10)}
                  </span>
                )}
              </div>
            )}
          </div>
          <button
            onClick={onClose}
            aria-label="Close match story"
            className="rounded-md border border-white/10 bg-white/[0.04] p-1.5 text-zinc-400 hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="overflow-y-auto p-5">
          {loading && (
            <div className="py-16 text-center font-mono-num text-xs text-zinc-500">
              LOADING MATCH TELEMETRY...
            </div>
          )}
          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-4 text-xs text-rose-200">
              {error}
            </div>
          )}

          {story && (
            <div className="space-y-5">
              {/* Head-to-Head Summary Strip */}
              <div className="grid grid-cols-3 divide-x divide-[var(--theme-border)] rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] py-3 text-center">
                <div className="px-3">
                  <div className="text-[11px] text-zinc-500">{story.home_team} (Home)</div>
                  <div className="font-display font-mono-num mt-0.5 text-2xl font-bold" style={{ color: theme.accent }}>
                    {story.home_xg.toFixed(2)} xG
                  </div>
                  <div className="font-mono-num text-[10px] text-zinc-500">{story.home_shots} shots</div>
                </div>
                <div className="px-3">
                  <div className="text-[11px] text-zinc-500">xG Differential</div>
                  <div className="font-display font-mono-num mt-0.5 text-2xl font-bold text-zinc-100">
                    {story.home_xg >= story.away_xg ? "+" : ""}
                    {(story.home_xg - story.away_xg).toFixed(2)}
                  </div>
                  <div className="font-mono-num text-[10px] text-zinc-500">Home − Away</div>
                </div>
                <div className="px-3">
                  <div className="text-[11px] text-zinc-500">{story.away_team} (Away)</div>
                  <div className="font-display font-mono-num mt-0.5 text-2xl font-bold" style={{ color: theme.secondary }}>
                    {story.away_xg.toFixed(2)} xG
                  </div>
                  <div className="font-mono-num text-[10px] text-zinc-500">{story.away_shots} shots</div>
                </div>
              </div>

              {/* 2-Column Visual Row: xG Race Chart + Dual-Team Full-Pitch Shotmap */}
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                {/* Cumulative xG Race Step Chart */}
                <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-4">
                  <div className="mb-3 flex items-center justify-between text-[11px]">
                    <span className="font-semibold uppercase tracking-wider text-zinc-200">
                      Cumulative xG Race
                    </span>
                    <div className="flex items-center gap-3 font-mono-num text-[10px]">
                      <span className="flex items-center gap-1" style={{ color: theme.accent }}>
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: theme.accent }} />
                        {story.home_team.slice(0, 12)}
                      </span>
                      <span className="flex items-center gap-1" style={{ color: theme.secondary }}>
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: theme.secondary }} />
                        {story.away_team.slice(0, 12)}
                      </span>
                    </div>
                  </div>
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={story.xg_race} margin={{ top: 8, right: 12, left: -18, bottom: 0 }}>
                        <CartesianGrid stroke="rgba(255,255,255,0.06)" vertical={false} />
                        <XAxis
                          dataKey="minute"
                          type="number"
                          domain={[0, 95]}
                          tickFormatter={(v) => `${v}'`}
                          tick={{ fill: "#71717a", fontSize: 10 }}
                          axisLine={{ stroke: "rgba(255,255,255,0.08)" }}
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
                            borderColor: "rgba(255,255,255,0.16)",
                            borderRadius: "8px",
                            fontSize: "11px",
                          }}
                          labelFormatter={(m) => `Minute ${m}'`}
                        />
                        <Line
                          type="stepAfter"
                          dataKey="home_xg"
                          name={story.home_team}
                          stroke={theme.accent}
                          strokeWidth={2.2}
                          dot={false}
                        />
                        <Line
                          type="stepAfter"
                          dataKey="away_xg"
                          name={story.away_team}
                          stroke={theme.secondary}
                          strokeWidth={2.2}
                          dot={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* Dual-Team Full-Pitch Shotmap */}
                <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-4">
                  <div className="mb-3 flex items-center justify-between text-[11px]">
                    <span className="font-semibold uppercase tracking-wider text-zinc-200">
                      Dual-Team Shotmap
                    </span>
                    <span className="font-mono-num text-[10px] text-zinc-500">
                      ← {story.away_team.slice(0, 10)} · {story.home_team.slice(0, 10)} →
                    </span>
                  </div>
                  <div className="relative">
                    <svg
                      viewBox="-2 -2 109 72"
                      className="h-56 w-full rounded border border-white/[0.08]"
                      style={{ backgroundColor: theme.pitchBase }}
                    >
                      <g fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth={0.35}>
                        <rect x={0} y={0} width={105} height={68} />
                        <line x1={52.5} y1={0} x2={52.5} y2={68} />
                        <circle cx={52.5} cy={34} r={9.15} />
                        <rect x={0} y={13.84} width={16.5} height={40.32} />
                        <rect x={88.5} y={13.84} width={16.5} height={40.32} />
                      </g>
                      {story.shots.map((s) => {
                        const r = Math.max(0.95, Math.min(2.6, 0.75 + Math.sqrt(s.xg) * 2.2));
                        const isGoal = s.outcome === "Goal";
                        const color = s.team === "Home" ? theme.accent : theme.secondary;
                        return (
                          <circle
                            key={s.id}
                            cx={s.x}
                            cy={s.y}
                            r={r}
                            fill={isGoal ? color : "transparent"}
                            fillOpacity={isGoal ? 0.92 : 0}
                            stroke={color}
                            strokeWidth={isGoal ? 0.5 : 0.45}
                            className="cursor-pointer"
                            onMouseEnter={() => setHoveredShot(s)}
                            onMouseLeave={() => setHoveredShot(null)}
                          />
                        );
                      })}
                    </svg>
                    {hoveredShot && (
                      <div className="pointer-events-none absolute bottom-2 left-2 rounded border border-white/15 bg-[#09090b]/95 px-2.5 py-1.5 font-mono-num text-[10px] text-zinc-200 shadow-lg">
                        <strong className="text-white">{hoveredShot.player_name}</strong> ({hoveredShot.minute}&apos;) ·{" "}
                        {hoveredShot.outcome} · {hoveredShot.xg.toFixed(2)} xG
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Team Average Positions & Passing Network */}
              {story.passing_networks && (
                <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                        Team Average Positions & Passing Network
                      </div>
                      <p className="mt-0.5 text-[11px] text-zinc-500">
                        {story.has_exact_pass_links
                          ? "Plotted at mean verified event coordinates · Line width ∝ completed passes between teammates"
                          : "Plotted at mean verified event coordinates · Node size ∝ recorded actions (exact teammate links captured on newly synced fixtures)"}
                      </p>
                    </div>
                    <div className="inline-flex rounded-md border border-[var(--theme-border)] bg-[var(--theme-canvas)] p-0.5 text-[11px]">
                      <button
                        onClick={() => setNetSide("home")}
                        className={`rounded px-2.5 py-1 font-medium ${
                          netSide === "home" ? "theme-accent-bg" : "text-zinc-400 hover:text-zinc-100"
                        }`}
                      >
                        {story.home_team}
                      </button>
                      <button
                        onClick={() => setNetSide("away")}
                        className={`rounded px-2.5 py-1 font-medium ${
                          netSide === "away" ? "theme-accent-bg" : "text-zinc-400 hover:text-zinc-100"
                        }`}
                      >
                        {story.away_team}
                      </button>
                    </div>
                  </div>

                  {(() => {
                    const net = story.passing_networks[netSide];
                    const nodeMap = new Map(net.nodes.map((n) => [n.player_id, n]));
                    const maxActions = Math.max(1, ...net.nodes.map((n) => n.actions));
                    const maxEdge = Math.max(1, ...net.edges.map((e) => e.count));
                    const sideColor = netSide === "home" ? theme.accent : theme.secondary;

                    return (
                      <svg
                        viewBox="-2 -2 109 72"
                        className="h-auto max-h-[300px] w-full rounded border border-white/[0.08]"
                        style={{ backgroundColor: theme.pitchBase }}
                      >
                        <g fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth={0.3}>
                          <rect x={0} y={0} width={105} height={68} />
                          <line x1={52.5} y1={0} x2={52.5} y2={68} />
                          <circle cx={52.5} cy={34} r={9.15} />
                          <rect x={0} y={13.84} width={16.5} height={40.32} />
                          <rect x={88.5} y={13.84} width={16.5} height={40.32} />
                        </g>

                        {/* Exact Teammate Pass Links (when captured) */}
                        {net.edges.map((edge, idx) => {
                          const n1 = nodeMap.get(edge.from_id);
                          const n2 = nodeMap.get(edge.to_id);
                          if (!n1 || !n2) return null;
                          const w = 0.25 + (edge.count / maxEdge) * 1.45;
                          return (
                            <line
                              key={idx}
                              x1={n1.avg_x}
                              y1={n1.avg_y}
                              x2={n2.avg_x}
                              y2={n2.avg_y}
                              stroke={sideColor}
                              strokeOpacity={0.22 + (edge.count / maxEdge) * 0.55}
                              strokeWidth={w}
                            />
                          );
                        })}

                        {/* Starter Average Position Nodes */}
                        {net.nodes.map((n) => {
                          const r = 1.65 + (n.actions / maxActions) * 1.85;
                          const short = n.player_name.split(" ").slice(-1)[0].slice(0, 10);
                          return (
                            <g
                              key={n.player_id}
                              className="cursor-pointer"
                              onClick={() => {
                                if (onOpenPlayer) {
                                  onOpenPlayer(n.player_id);
                                  onClose();
                                }
                              }}
                            >
                              <circle
                                cx={n.avg_x}
                                cy={n.avg_y}
                                r={r}
                                fill={theme.surface2}
                                stroke={sideColor}
                                strokeWidth={0.55}
                              />
                              <text
                                x={n.avg_x}
                                y={n.avg_y + 0.65}
                                textAnchor="middle"
                                fill="#fafafa"
                                fontSize="1.7"
                                fontWeight="700"
                                fontFamily="IBM Plex Mono, monospace"
                              >
                                {n.position ?? ""}
                              </text>
                              <text
                                x={n.avg_x}
                                y={n.avg_y + r + 2.3}
                                textAnchor="middle"
                                fill="#e4e4e7"
                                fontSize="2.1"
                                fontWeight="600"
                                fontFamily="DM Sans, sans-serif"
                              >
                                {short}
                              </text>
                            </g>
                          );
                        })}
                      </svg>
                    );
                  })()}
                </div>
              )}

              {/* Top Performers Table */}
              <div className="overflow-hidden rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]">
                <div className="border-b border-white/[0.07] px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-zinc-200">
                  Top Match Performers (Both Sides)
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/[0.07] bg-[var(--theme-surface-2)] font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
                      <tr>
                        <th className="px-4 py-2">Player</th>
                        <th className="px-3 py-2">Team</th>
                        <th className="px-3 py-2">Role</th>
                        <th className="px-3 py-2 text-right">Min</th>
                        <th className="px-3 py-2 text-right">G / A</th>
                        <th className="px-3 py-2 text-right">xG</th>
                        <th className="px-3 py-2 text-right">xA</th>
                        <th className="px-3 py-2 text-right">Prog</th>
                        <th className="px-4 py-2 text-right">Impact</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/[0.05]">
                      {story.top_performers.map((p) => (
                        <tr
                          key={p.player_id}
                          onClick={() => {
                            if (onOpenPlayer) {
                              onOpenPlayer(p.player_id);
                              onClose();
                            }
                          }}
                          className="cursor-pointer hover:bg-white/[0.03]"
                        >
                          <td className="px-4 py-2 font-medium text-zinc-100">{p.player_name}</td>
                          <td className="px-3 py-2 text-zinc-400">{p.team_name ?? "—"}</td>
                          <td className="font-mono-num px-3 py-2 text-[11px] text-zinc-400">
                            {p.position ?? "—"}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right text-zinc-400">
                            {p.minutes ?? "—"}&apos;
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right text-zinc-200">
                            {p.goals} / {p.assists}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right text-zinc-200">
                            {p.xg.toFixed(2)}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right text-zinc-300">
                            {p.xa.toFixed(2)}
                          </td>
                          <td className="font-mono-num px-3 py-2 text-right text-zinc-400">
                            {p.progressive_actions}
                          </td>
                          <td
                            className="font-mono-num px-4 py-2 text-right font-semibold"
                            style={{ color: theme.accent }}
                          >
                            {p.impact_score.toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
