import { useMemo, useState } from "react";
import type { PitchEventItem, ShootingHeatmapResponse, ShotItem } from "../types/api";

const PITCH_L = 105;
const PITCH_W = 68;

const OUTCOME_COLORS: Record<string, { fill: string; stroke: string; label: string }> = {
  Goal: { fill: "#10b981", stroke: "#a7f3d0", label: "Goal" },
  Saved: { fill: "#38bdf8", stroke: "#bae6fd", label: "Saved" },
  Missed: { fill: "#f43f5e", stroke: "#fecdd3", label: "Missed" },
  Blocked: { fill: "#94a3b8", stroke: "#e2e8f0", label: "Blocked" },
  Other: { fill: "#f59e0b", stroke: "#fde68a", label: "Other" },
};

const EVENT_COLORS: Record<string, string> = {
  Pass: "#38bdf8",
  ProgressiveCarry: "#a855f7",
  Dribble: "#f59e0b",
  Tackle: "#10b981",
  Interception: "#22d3ee",
  BallRecovery: "#84cc16",
  Goalkeeper: "#f43f5e",
};

function heatColor(intensity: number): string {
  // Smooth thermal ramp: transparent deep teal -> emerald -> amber -> orange-red
  const t = Math.max(0, Math.min(1, intensity));
  if (t < 0.35) {
    const p = t / 0.35;
    return `rgba(16, 185, 129, ${(0.08 + p * 0.32).toFixed(3)})`;
  }
  if (t < 0.7) {
    const p = (t - 0.35) / 0.35;
    const r = Math.round(16 + p * (245 - 16));
    const g = Math.round(185 - p * (185 - 158));
    const b = Math.round(129 - p * (129 - 11));
    return `rgba(${r}, ${g}, ${b}, ${(0.4 + p * 0.32).toFixed(3)})`;
  }
  const p = (t - 0.7) / 0.3;
  const r = Math.round(245 + p * (244 - 245));
  const g = Math.round(158 - p * (158 - 63));
  const b = Math.round(11 + p * (94 - 11));
  return `rgba(${r}, ${g}, ${b}, ${(0.72 + p * 0.24).toFixed(3)})`;
}

interface PitchCanvasProps {
  mode: "shotmap" | "heatmap" | "events";
  shots?: ShotItem[];
  heatmap?: ShootingHeatmapResponse | null;
  events?: PitchEventItem[];
  zoomHalf?: boolean;
}

export function PitchCanvas({
  mode,
  shots = [],
  heatmap = null,
  events = [],
  zoomHalf = true,
}: PitchCanvasProps) {
  const [hoveredShot, setHoveredShot] = useState<ShotItem | null>(null);
  const [hoveredEvent, setHoveredEvent] = useState<PitchEventItem | null>(null);

  const viewBox = useMemo(() => {
    if (zoomHalf && mode !== "events") {
      // Attacking half (x = 50 to 108 to include goal net)
      return "50 -2 59 72";
    }
    return "-3 -2 111 72";
  }, [zoomHalf, mode]);

  const cellWidth = useMemo(() => {
    if (!heatmap) return 1.5;
    return (heatmap.bounds.x_max - heatmap.bounds.x_min) / Math.max(1, heatmap.grid_x);
  }, [heatmap]);

  const cellHeight = useMemo(() => {
    if (!heatmap) return 2.4;
    return (heatmap.bounds.y_max - heatmap.bounds.y_min) / Math.max(1, heatmap.grid_y);
  }, [heatmap]);

  return (
    <div className="relative w-full overflow-hidden rounded-2xl border border-slate-800/90 bg-[#0b141a] shadow-2xl">
      {/* Direction indicator */}
      <div className="flex items-center justify-between border-b border-slate-800/80 bg-slate-950/60 px-4 py-2 text-xs text-slate-400">
        <span className="font-medium text-slate-300">
          {mode === "shotmap" && "Interactive Shotmap (Exact 105m × 68m Coordinates)"}
          {mode === "heatmap" &&
            `Shooting Heatmap — ${
              heatmap?.mode === "goals"
                ? "Goal Locations"
                : heatmap?.mode === "xg"
                  ? "xG-Weighted Density"
                  : "Shot Frequency Density"
            }`}
          {mode === "events" && "Positional Action Map (Genuine Event Coordinates)"}
        </span>
        <span className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-emerald-400/90">
          Attacking Direction →
        </span>
      </div>

      <div className="relative p-3 sm:p-4">
        <svg
          viewBox={viewBox}
          className="h-auto max-h-[520px] w-full select-none"
          role="img"
          aria-label="Football pitch spatial visualization"
        >
          <defs>
            <linearGradient id="pitchTurf" x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="#0c1c18" />
              <stop offset="50%" stopColor="#0f231e" />
              <stop offset="100%" stopColor="#0c1c18" />
            </linearGradient>
            <filter id="heatBlur" x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="1.4" />
            </filter>
            <marker
              id="arrowHead"
              viewBox="0 0 10 10"
              refX="7"
              refY="5"
              markerWidth="3.2"
              markerHeight="3.2"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="currentColor" />
            </marker>
          </defs>

          {/* Pitch base & alternating grass stripes */}
          <rect x={0} y={0} width={PITCH_L} height={PITCH_W} fill="url(#pitchTurf)" rx={0.6} />
          {Array.from({ length: 10 }).map((_, idx) => (
            <rect
              key={idx}
              x={idx * (PITCH_L / 10)}
              y={0}
              width={PITCH_L / 10}
              height={PITCH_W}
              fill={idx % 2 === 0 ? "rgba(255,255,255,0.018)" : "transparent"}
            />
          ))}

          {/* KDE Heatmap Layer (under pitch lines for crisp readability) */}
          {mode === "heatmap" && heatmap && heatmap.cells.length > 0 && (
            <g filter="url(#heatBlur)">
              {heatmap.cells.map((cell, i) => (
                <rect
                  key={i}
                  x={cell.x - cellWidth * 0.65}
                  y={cell.y - cellHeight * 0.65}
                  width={cellWidth * 1.3}
                  height={cellHeight * 1.3}
                  rx={0.8}
                  fill={heatColor(cell.intensity)}
                />
              ))}
            </g>
          )}

          {/* Accurate FIFA Pitch Markings (105m x 68m) */}
          <g fill="none" stroke="rgba(226,232,240,0.34)" strokeWidth={0.32}>
            {/* Outer touchlines & goal lines */}
            <rect x={0} y={0} width={PITCH_L} height={PITCH_W} />
            {/* Halfway line & center circle */}
            <line x1={PITCH_L / 2} y1={0} x2={PITCH_L / 2} y2={PITCH_W} />
            <circle cx={PITCH_L / 2} cy={PITCH_W / 2} r={9.15} />
            <circle cx={PITCH_L / 2} cy={PITCH_W / 2} r={0.45} fill="rgba(226,232,240,0.45)" />

            {/* Left (defending) penalty area & 6-yard box */}
            <rect x={0} y={(PITCH_W - 40.32) / 2} width={16.5} height={40.32} />
            <rect x={0} y={(PITCH_W - 18.32) / 2} width={5.5} height={18.32} />
            <circle cx={11} cy={PITCH_W / 2} r={0.38} fill="rgba(226,232,240,0.45)" />
            <path d="M 16.5 26.68 A 9.15 9.15 0 0 1 16.5 41.32" />
            {/* Left goal */}
            <rect x={-2.2} y={(PITCH_W - 7.32) / 2} width={2.2} height={7.32} stroke="rgba(226,232,240,0.55)" />

            {/* Right (attacking) penalty area & 6-yard box */}
            <rect x={PITCH_L - 16.5} y={(PITCH_W - 40.32) / 2} width={16.5} height={40.32} />
            <rect x={PITCH_L - 5.5} y={(PITCH_W - 18.32) / 2} width={5.5} height={18.32} />
            <circle cx={PITCH_L - 11} cy={PITCH_W / 2} r={0.38} fill="rgba(226,232,240,0.45)" />
            <path d="M 88.5 26.68 A 9.15 9.15 0 0 0 88.5 41.32" />
            {/* Right attacking goal */}
            <rect
              x={PITCH_L}
              y={(PITCH_W - 7.32) / 2}
              width={2.2}
              height={7.32}
              stroke="rgba(52,211,153,0.75)"
              fill="rgba(16,185,129,0.08)"
            />
          </g>

          {/* Subtle shot dots overlay on heatmap so exact points remain inspectable */}
          {mode === "heatmap" &&
            shots
              .filter((s) => (heatmap?.mode === "goals" ? s.outcome === "Goal" : true))
              .map((shot) => (
                <circle
                  key={`hm-${shot.id}`}
                  cx={shot.norm_x}
                  cy={shot.norm_y}
                  r={0.48}
                  fill="rgba(255,255,255,0.45)"
                />
              ))}

          {/* Interactive Shotmap Points */}
          {mode === "shotmap" &&
            shots.map((shot) => {
              const style = OUTCOME_COLORS[shot.outcome] ?? OUTCOME_COLORS.Other;
              const radius = Math.max(0.78, Math.min(2.3, 0.65 + Math.sqrt(shot.xg) * 2.1));
              const isHovered = hoveredShot?.id === shot.id;
              return (
                <g
                  key={shot.id}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredShot(shot)}
                  onMouseLeave={() => setHoveredShot(null)}
                >
                  {shot.outcome === "Goal" && (
                    <circle
                      cx={shot.norm_x}
                      cy={shot.norm_y}
                      r={radius + 0.55}
                      fill="rgba(16,185,129,0.22)"
                    />
                  )}
                  <circle
                    cx={shot.norm_x}
                    cy={shot.norm_y}
                    r={isHovered ? radius * 1.28 : radius}
                    fill={style.fill}
                    fillOpacity={shot.outcome === "Goal" ? 0.95 : 0.78}
                    stroke={isHovered ? "#ffffff" : style.stroke}
                    strokeWidth={isHovered ? 0.42 : 0.24}
                  />
                </g>
              );
            })}

          {/* Positional Spatial Event Map (Passes, Progressive Carries, Tackles, Interceptions, GK) */}
          {mode === "events" &&
            events.slice(0, 450).map((ev) => {
              if (ev.norm_x === null || ev.norm_y === null) return null;
              const color = EVENT_COLORS[ev.event_type] ?? "#94a3b8";
              const isVector = ev.end_norm_x !== null && ev.end_norm_y !== null;
              const isHovered = hoveredEvent?.id === ev.id;
              return (
                <g
                  key={ev.id}
                  style={{ color }}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredEvent(ev)}
                  onMouseLeave={() => setHoveredEvent(null)}
                >
                  {isVector ? (
                    <line
                      x1={ev.norm_x}
                      y1={ev.norm_y}
                      x2={ev.end_norm_x!}
                      y2={ev.end_norm_y!}
                      stroke={color}
                      strokeWidth={isHovered ? 0.65 : 0.35}
                      strokeOpacity={isHovered ? 1 : 0.65}
                      markerEnd="url(#arrowHead)"
                    />
                  ) : (
                    <circle
                      cx={ev.norm_x}
                      cy={ev.norm_y}
                      r={isHovered ? 1.25 : 0.85}
                      fill={color}
                      fillOpacity={0.82}
                      stroke={isHovered ? "#fff" : "#0f172a"}
                      strokeWidth={0.25}
                    />
                  )}
                </g>
              );
            })}
        </svg>

        {/* Floating Shot Hover Tooltip */}
        {mode === "shotmap" && hoveredShot && (
          <div className="pointer-events-none absolute right-5 top-5 z-20 w-64 rounded-xl border border-slate-700/90 bg-slate-950/95 p-3.5 text-xs shadow-2xl backdrop-blur">
            <div className="mb-2 flex items-center justify-between">
              <span
                className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                style={{
                  backgroundColor: `${(OUTCOME_COLORS[hoveredShot.outcome] ?? OUTCOME_COLORS.Other).fill}22`,
                  color: (OUTCOME_COLORS[hoveredShot.outcome] ?? OUTCOME_COLORS.Other).fill,
                }}
              >
                ● {hoveredShot.outcome}
              </span>
              <span className="font-mono-num font-semibold text-emerald-400">
                {hoveredShot.xg.toFixed(3)} xG
              </span>
            </div>
            <div className="space-y-1 text-slate-300">
              <div className="font-semibold text-slate-100">
                vs {hoveredShot.opponent ?? "Opponent"} ({hoveredShot.venue ?? "—"})
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Date</span>
                <span className="font-mono-num text-slate-200">
                  {hoveredShot.match_date ? hoveredShot.match_date.slice(0, 10) : "—"}
                </span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Minute / Half</span>
                <span className="font-mono-num text-slate-200">
                  {hoveredShot.minute ?? "—"}&apos; ({hoveredShot.half ?? "—"})
                </span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Body Part / Type</span>
                <span className="text-slate-200">{hoveredShot.shot_type ?? "—"}</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Situation</span>
                <span className="text-slate-200">{hoveredShot.situation ?? "—"}</span>
              </div>
              <div className="flex justify-between text-slate-400">
                <span>Pitch Coords</span>
                <span className="font-mono-num text-slate-300">
                  ({hoveredShot.norm_x.toFixed(1)}m, {hoveredShot.norm_y.toFixed(1)}m)
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Floating Event Hover Tooltip */}
        {mode === "events" && hoveredEvent && (
          <div className="pointer-events-none absolute right-5 top-5 z-20 w-56 rounded-xl border border-slate-700/90 bg-slate-950/95 p-3 text-xs shadow-2xl">
            <div className="mb-1 flex items-center justify-between font-semibold text-slate-100">
              <span>{hoveredEvent.event_type}</span>
              <span className="font-mono-num text-slate-400">{hoveredEvent.minute ?? "—"}&apos;</span>
            </div>
            <div className="text-slate-300">Outcome: {hoveredEvent.outcome ?? "Recorded"}</div>
            {hoveredEvent.norm_x !== null && hoveredEvent.norm_y !== null && (
              <div className="mt-1 font-mono-num text-[11px] text-slate-400">
                Start: ({hoveredEvent.norm_x.toFixed(1)}m, {hoveredEvent.norm_y.toFixed(1)}m)
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 bg-slate-950/60 px-4 py-2.5 text-xs">
        {mode === "shotmap" && (
          <>
            <div className="flex flex-wrap items-center gap-4">
              {Object.entries(OUTCOME_COLORS).map(([key, cfg]) => (
                <span key={key} className="inline-flex items-center gap-1.5 text-slate-300">
                  <span
                    className="h-2.5 w-2.5 rounded-full"
                    style={{ backgroundColor: cfg.fill }}
                  />
                  {cfg.label}
                </span>
              ))}
            </div>
            <span className="text-slate-400">Circle size proportional to shot xG</span>
          </>
        )}

        {mode === "heatmap" && (
          <>
            <span className="text-amber-300/90">
              Note: Shooting heatmap measures shot coordinate density only — not player movement.
            </span>
            {heatmap?.spatial_summary && (
              <div className="flex items-center gap-4 font-mono-num text-slate-300">
                <span>Avg Dist: {heatmap.spatial_summary.avg_shot_distance_m}m</span>
                <span>Central: {heatmap.spatial_summary.central_zone_share_pct}%</span>
                <span>Wide: {heatmap.spatial_summary.wide_zone_share_pct}%</span>
              </div>
            )}
          </>
        )}

        {mode === "events" && (
          <div className="flex flex-wrap items-center gap-4">
            {Object.entries(EVENT_COLORS).map(([key, color]) => (
              <span key={key} className="inline-flex items-center gap-1.5 text-slate-300">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: color }} />
                {key}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
