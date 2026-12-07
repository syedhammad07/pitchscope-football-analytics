import { useMemo, useState } from "react";
import type { CompetitionTheme } from "../theme/competitionThemes";
import { COMPETITION_THEMES } from "../theme/competitionThemes";
import type { PitchEventItem, ShootingHeatmapResponse, ShotItem } from "../types/api";

const PITCH_L = 105;
const PITCH_W = 68;

// Editorial perceptual inferno/magma thermal scale for KDE shooting heatmaps
function thermalColor(intensity: number): string {
  const t = Math.max(0, Math.min(1, intensity));
  if (t < 0.25) {
    const p = t / 0.25;
    return `rgba(88, 28, 135, ${(0.1 + p * 0.35).toFixed(3)})`; // deep indigo-violet
  }
  if (t < 0.55) {
    const p = (t - 0.25) / 0.3;
    const r = Math.round(88 + p * (225 - 88));
    const g = Math.round(28 + p * (29 - 28));
    const b = Math.round(135 - p * (135 - 72));
    return `rgba(${r}, ${g}, ${b}, ${(0.45 + p * 0.28).toFixed(3)})`; // crimson-rose
  }
  if (t < 0.82) {
    const p = (t - 0.55) / 0.27;
    const r = Math.round(225 + p * (249 - 225));
    const g = Math.round(29 + p * (145 - 29));
    const b = Math.round(72 - p * (72 - 22));
    return `rgba(${r}, ${g}, ${b}, ${(0.73 + p * 0.17).toFixed(3)})`; // molten orange-amber
  }
  const p = (t - 0.82) / 0.18;
  const r = Math.round(249 - p * (249 - 235));
  const g = Math.round(145 + p * (250 - 145));
  const b = Math.round(22 + p * (120 - 22));
  return `rgba(${r}, ${g}, ${b}, ${(0.9 + p * 0.08).toFixed(3)})`; // incandescent pale-gold
}

const EVENT_COLORS: Record<string, string> = {
  Pass: "#38bdf8",
  ProgressiveCarry: "#c6f432",
  Dribble: "#f59e0b",
  Tackle: "#34d399",
  Interception: "#22d3ee",
  BallRecovery: "#a78bfa",
  Goalkeeper: "#fb7185",
};

interface PitchCanvasProps {
  mode: "shotmap" | "heatmap" | "events";
  shots?: ShotItem[];
  heatmap?: ShootingHeatmapResponse | null;
  events?: PitchEventItem[];
  zoomHalf?: boolean;
  compact?: boolean;
  theme?: CompetitionTheme;
}

export function PitchCanvas({
  mode,
  shots = [],
  heatmap = null,
  events = [],
  zoomHalf = true,
  compact = false,
  theme = COMPETITION_THEMES.DEFAULT,
}: PitchCanvasProps) {
  const [hoveredShot, setHoveredShot] = useState<ShotItem | null>(null);
  const [hoveredEvent, setHoveredEvent] = useState<PitchEventItem | null>(null);
  const pitchAccent = theme.pitchAccent ?? theme.accent;

  const viewBox = useMemo(() => {
    if (zoomHalf && mode !== "events") {
      // Attacking 2/3 horizontal crop (x=36 to 108.5) fills wide containers cleanly with center circle context
      return "36 -2 72.5 72";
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
    <div className="theme-surface overflow-hidden rounded-lg border">
      {/* Architectural Pitch Header Strip */}
      <div className="flex items-center justify-between border-b border-white/[0.07] bg-black/20 px-4 py-2 text-[11px]">
        <div className="flex items-center gap-2 font-mono-num uppercase tracking-wider text-zinc-400">
          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: theme.accent }} />
          {mode === "shotmap" && "Shot Telemetry · 105×68m"}
          {mode === "heatmap" &&
            `Shooting Density · ${
              heatmap?.mode === "goals"
                ? "Goals"
                : heatmap?.mode === "xg"
                  ? "xG-Weighted"
                  : "Frequency"
            }`}
          {mode === "events" && "Spatial Event Stream · Full Pitch"}
        </div>
        <span className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
          Attack →
        </span>
      </div>

      {/* Pitch SVG Stage */}
      <div
        className="theme-pitch-stage relative flex justify-center px-3 py-4 sm:px-5"
        style={{ backgroundColor: theme.mode === "light" ? "#1d0020" : theme.canvas }}
      >
        <svg
          viewBox={viewBox}
          preserveAspectRatio="xMidYMid meet"
          className={`block h-auto w-full select-none ${
            compact ? "max-h-[400px]" : "max-h-[500px]"
          }`}
          role="img"
          aria-label="Tactical football pitch visualization"
        >
          <defs>
            <filter id="kdeBlur" x="-25%" y="-25%" width="150%" height="150%">
              <feGaussianBlur stdDeviation="1.55" />
            </filter>
            <pattern id="goalNet" width="1.1" height="1.1" patternUnits="userSpaceOnUse">
              <path
                d="M 1.1 0 L 0 0 0 1.1"
                fill="none"
                stroke="rgba(255,255,255,0.14)"
                strokeWidth="0.16"
              />
            </pattern>
            <marker
              id="vecArrow"
              viewBox="0 0 10 10"
              refX="7"
              refY="5"
              markerWidth="3"
              markerHeight="3"
              orient="auto-start-reverse"
            >
              <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill="currentColor" />
            </marker>
          </defs>

          {/* Architectural Competition-Tinted Pitch Base */}
          <rect x={0} y={0} width={PITCH_L} height={PITCH_W} fill={theme.pitchBase} rx={0.4} />
          {/* Subtle Mow Stripes */}
          {Array.from({ length: 12 }).map((_, idx) => (
            <rect
              key={idx}
              x={idx * (PITCH_L / 12)}
              y={0}
              width={PITCH_L / 12}
              height={PITCH_W}
              fill={idx % 2 === 0 ? theme.pitchStripe : "transparent"}
            />
          ))}

          {/* Subtle Tactical Zone Reference Lines (Half-spaces & Zone 14) */}
          <g stroke="rgba(255,255,255,0.045)" strokeWidth={0.18} strokeDasharray="1.2 1.6">
            <line x1={0} y1={13.84} x2={PITCH_L} y2={13.84} />
            <line x1={0} y1={54.16} x2={PITCH_L} y2={54.16} />
            <line x1={0} y1={24.84} x2={PITCH_L} y2={24.84} />
            <line x1={0} y1={43.16} x2={PITCH_L} y2={43.16} />
            <line x1={70} y1={0} x2={70} y2={PITCH_W} />
          </g>

          {/* KDE Thermal Heatmap Layer */}
          {mode === "heatmap" && heatmap && heatmap.cells.length > 0 && (
            <g filter="url(#kdeBlur)">
              {heatmap.cells.map((cell, i) => (
                <rect
                  key={i}
                  x={cell.x - cellWidth * 0.68}
                  y={cell.y - cellHeight * 0.68}
                  width={cellWidth * 1.36}
                  height={cellHeight * 1.36}
                  rx={0.9}
                  fill={thermalColor(cell.intensity)}
                />
              ))}
            </g>
          )}

          {/* FIFA Precision Chalk Markings */}
          <g fill="none" stroke="rgba(255,255,255,0.24)" strokeWidth={0.26}>
            <rect x={0} y={0} width={PITCH_L} height={PITCH_W} />
            <line x1={PITCH_L / 2} y1={0} x2={PITCH_L / 2} y2={PITCH_W} />
            <circle cx={PITCH_L / 2} cy={PITCH_W / 2} r={9.15} />
            <circle cx={PITCH_L / 2} cy={PITCH_W / 2} r={0.36} fill="rgba(255,255,255,0.38)" />

            {/* Subtle Competition Center-Circle Watermark */}
            <text
              x={PITCH_L / 2}
              y={PITCH_W / 2 + 5.2}
              textAnchor="middle"
              fill="rgba(255,255,255,0.065)"
              stroke="none"
              fontSize="2.8"
              fontWeight="700"
              letterSpacing="0.55"
              fontFamily="Space Grotesk, sans-serif"
            >
              {theme.shortLabel}
            </text>

            {/* Defending Box */}
            <rect x={0} y={(PITCH_W - 40.32) / 2} width={16.5} height={40.32} />
            <rect x={0} y={(PITCH_W - 18.32) / 2} width={5.5} height={18.32} />
            <circle cx={11} cy={PITCH_W / 2} r={0.34} fill="rgba(255,255,255,0.38)" />
            <path d="M 16.5 26.68 A 9.15 9.15 0 0 1 16.5 41.32" />
            <rect x={-2.2} y={(PITCH_W - 7.32) / 2} width={2.2} height={7.32} fill="url(#goalNet)" stroke="rgba(255,255,255,0.4)" />

            {/* Attacking Box */}
            <rect x={PITCH_L - 16.5} y={(PITCH_W - 40.32) / 2} width={16.5} height={40.32} />
            <rect x={PITCH_L - 5.5} y={(PITCH_W - 18.32) / 2} width={5.5} height={18.32} />
            <circle cx={PITCH_L - 11} cy={PITCH_W / 2} r={0.34} fill="rgba(255,255,255,0.38)" />
            <path d="M 88.5 26.68 A 9.15 9.15 0 0 0 88.5 41.32" />
            <rect
              x={PITCH_L}
              y={(PITCH_W - 7.32) / 2}
              width={2.2}
              height={7.32}
              fill="url(#goalNet)"
              stroke={pitchAccent}
              strokeOpacity={0.8}
              strokeWidth={0.36}
            />
          </g>

          {/* Subtle Exact Coordinate Pips on Heatmap */}
          {mode === "heatmap" &&
            shots
              .filter((s) => (heatmap?.mode === "goals" ? s.outcome === "Goal" : true))
              .map((shot) => (
                <circle
                  key={`hm-${shot.id}`}
                  cx={shot.norm_x}
                  cy={shot.norm_y}
                  r={0.38}
                  fill="rgba(255,255,255,0.55)"
                />
              ))}

          {/* Shotmap Markers — Opta / StatsBomb Encoding (Solid = On Target, Hollow = Off Target) */}
          {mode === "shotmap" &&
            shots.map((shot) => {
              const r = Math.max(0.75, Math.min(2.25, 0.62 + Math.sqrt(shot.xg) * 2.1));
              const isHover = hoveredShot?.id === shot.id;
              const isGoal = shot.outcome === "Goal";
              const isSaved = shot.outcome === "Saved";
              const isMissed = shot.outcome === "Missed";
              const isBlocked = shot.outcome === "Blocked";

              return (
                <g
                  key={shot.id}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredShot(shot)}
                  onMouseLeave={() => setHoveredShot(null)}
                >
                  {isGoal && (
                    <circle
                      cx={shot.norm_x}
                      cy={shot.norm_y}
                      r={r + 0.65}
                      fill="none"
                      stroke={pitchAccent}
                      strokeOpacity={0.42}
                      strokeWidth={0.28}
                    />
                  )}
                  {isBlocked ? (
                    <rect
                      x={shot.norm_x - r * 0.72}
                      y={shot.norm_y - r * 0.72}
                      width={r * 1.44}
                      height={r * 1.44}
                      transform={`rotate(45 ${shot.norm_x} ${shot.norm_y})`}
                      fill="#71717a"
                      fillOpacity={0.75}
                      stroke={isHover ? "#ffffff" : "#a1a1aa"}
                      strokeWidth={isHover ? 0.36 : 0.2}
                    />
                  ) : (
                    <circle
                      cx={shot.norm_x}
                      cy={shot.norm_y}
                      r={isHover ? r * 1.25 : r}
                      fill={
                        isGoal
                          ? pitchAccent
                          : isSaved
                            ? theme.secondary
                            : isMissed
                              ? theme.pitchBase
                              : "#f59e0b"
                      }
                      fillOpacity={isMissed ? 0.85 : isGoal ? 0.96 : 0.82}
                      stroke={
                        isHover
                          ? "#ffffff"
                          : isGoal
                            ? "#f4f4f5"
                            : isSaved
                              ? "#e0f2fe"
                              : isMissed
                                ? "#fb7185"
                                : "#fde68a"
                      }
                      strokeWidth={isMissed ? (isHover ? 0.48 : 0.34) : isHover ? 0.42 : 0.22}
                    />
                  )}
                </g>
              );
            })}

          {/* Spatial Events Layer */}
          {mode === "events" &&
            events.slice(0, 450).map((ev) => {
              if (ev.norm_x === null || ev.norm_y === null) return null;
              const color = EVENT_COLORS[ev.event_type] ?? "#a1a1aa";
              const isVec = ev.end_norm_x !== null && ev.end_norm_y !== null;
              const isHover = hoveredEvent?.id === ev.id;
              return (
                <g
                  key={ev.id}
                  style={{ color }}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredEvent(ev)}
                  onMouseLeave={() => setHoveredEvent(null)}
                >
                  {isVec ? (
                    <line
                      x1={ev.norm_x}
                      y1={ev.norm_y}
                      x2={ev.end_norm_x!}
                      y2={ev.end_norm_y!}
                      stroke={color}
                      strokeWidth={isHover ? 0.65 : 0.3}
                      strokeOpacity={isHover ? 1 : 0.62}
                      markerEnd="url(#vecArrow)"
                    />
                  ) : (
                    <circle
                      cx={ev.norm_x}
                      cy={ev.norm_y}
                      r={isHover ? 1.25 : 0.78}
                      fill={color}
                      fillOpacity={0.85}
                      stroke={isHover ? "#fff" : "#09090b"}
                      strokeWidth={0.22}
                    />
                  )}
                </g>
              );
            })}
        </svg>

        {/* Crisp Floating Hover Readout */}
        {mode === "shotmap" && hoveredShot && (
          <div className="pointer-events-none absolute left-4 top-4 z-20 w-60 rounded-lg border border-white/15 bg-[#09090b]/95 p-3 text-xs shadow-2xl backdrop-blur">
            <div className="mb-2 flex items-center justify-between border-b border-white/[0.08] pb-1.5">
              <span className="font-mono-num text-[11px] font-semibold uppercase tracking-wider text-zinc-100">
                {hoveredShot.outcome}
              </span>
              <span className="font-mono-num text-xs font-semibold text-[#c6f432]">
                {hoveredShot.xg.toFixed(3)} xG
              </span>
            </div>
            <div className="space-y-1 text-[11px]">
              <div className="font-medium text-zinc-100">
                vs {hoveredShot.opponent ?? "Opponent"} ({hoveredShot.venue ?? "—"})
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Clock</span>
                <span className="font-mono-num text-zinc-200">
                  {hoveredShot.minute ?? "—"}&apos; · {hoveredShot.match_date?.slice(0, 10) ?? "—"}
                </span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Body / Situation</span>
                <span className="text-zinc-200">
                  {hoveredShot.shot_type ?? "—"} · {hoveredShot.situation ?? "—"}
                </span>
              </div>
              <div className="flex justify-between text-zinc-400">
                <span>Coords</span>
                <span className="font-mono-num text-zinc-300">
                  {hoveredShot.norm_x.toFixed(1)}m, {hoveredShot.norm_y.toFixed(1)}m
                </span>
              </div>
            </div>
          </div>
        )}

        {mode === "events" && hoveredEvent && (
          <div className="pointer-events-none absolute left-4 top-4 z-20 w-52 rounded-lg border border-white/15 bg-[#09090b]/95 p-2.5 text-[11px] shadow-2xl">
            <div className="flex items-center justify-between font-semibold text-zinc-100">
              <span>{hoveredEvent.event_type}</span>
              <span className="font-mono-num text-zinc-400">{hoveredEvent.minute ?? "—"}&apos;</span>
            </div>
            <div className="mt-1 text-zinc-400">Outcome: {hoveredEvent.outcome ?? "Recorded"}</div>
          </div>
        )}
      </div>

      {/* Bottom Telemetry Bar & Legend */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/[0.07] bg-black/20 px-4 py-2.5 text-[11px]">
        {mode === "shotmap" && (
          <>
            <div className="flex flex-wrap items-center gap-4 text-zinc-400">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: pitchAccent }}
                />
                Goal
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: theme.secondary }}
                />
                Saved
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full border-[1.8px] border-[#fb7185]" />
                Missed
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rotate-45 bg-zinc-500" />
                Blocked
              </span>
            </div>
            <span className="font-mono-num text-[10px] text-zinc-500">
              Radius ∝ √xG · Hover shot to inspect
            </span>
          </>
        )}

        {mode === "heatmap" && (
          <>
            <div className="flex items-center gap-2.5">
              <span className="font-mono-num text-[10px] text-zinc-500">LOW</span>
              <div
                className="h-2 w-28 rounded-full"
                style={{
                  background:
                    "linear-gradient(90deg, rgba(88,28,135,0.5), #e11d48, #f97316, #ebfa78)",
                }}
              />
              <span className="font-mono-num text-[10px] text-zinc-500">HIGH</span>
              <span className="hidden text-zinc-500 sm:inline">· Shot distribution only (not movement)</span>
            </div>
            {heatmap?.spatial_summary && (
              <div className="flex items-center gap-4 font-mono-num text-zinc-300">
                <span>AVG {heatmap.spatial_summary.avg_shot_distance_m}m</span>
                <span>CENTRAL {heatmap.spatial_summary.central_zone_share_pct}%</span>
                <span>WIDE {heatmap.spatial_summary.wide_zone_share_pct}%</span>
              </div>
            )}
          </>
        )}

        {mode === "events" && (
          <div className="flex flex-wrap items-center gap-3.5 text-zinc-400">
            {Object.entries(EVENT_COLORS).map(([key, color]) => (
              <span key={key} className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
                {key}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
