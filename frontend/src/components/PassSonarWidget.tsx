import { useState } from "react";
import type { CompetitionTheme } from "../theme/competitionThemes";
import type {
  ChanceVectorItem,
  PassSonarBin,
  TacticalProfileResponse,
  XtGridCell,
} from "../types/api";

interface PassSonarWidgetProps {
  data: TacticalProfileResponse | null;
  theme: CompetitionTheme;
}

const DIRECTION_LABELS: Record<number, string> = {
  0: "FWD",
  90: "RIGHT",
  180: "BACK",
  270: "LEFT",
};

function describeWedge(
  cx: number,
  cy: number,
  radius: number,
  startDeg: number,
  endDeg: number
): string {
  // Orient 0 deg = UP (toward opponent goal) on the radial Pass Sonar
  const toRad = (deg: number) => ((deg - 90) * Math.PI) / 180;
  const x1 = cx + radius * Math.cos(toRad(startDeg));
  const y1 = cy + radius * Math.sin(toRad(startDeg));
  const x2 = cx + radius * Math.cos(toRad(endDeg));
  const y2 = cy + radius * Math.sin(toRad(endDeg));
  return `M ${cx} ${cy} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${radius.toFixed(2)} ${radius.toFixed(
    2
  )} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;
}

export function PassSonarWidget({ data, theme }: PassSonarWidgetProps) {
  const [hoveredBin, setHoveredBin] = useState<PassSonarBin | null>(null);
  const [pitchOverlay, setPitchOverlay] = useState<"xt" | "chances">("xt");
  const [hoveredCell, setHoveredCell] = useState<XtGridCell | null>(null);
  const [hoveredChance, setHoveredChance] = useState<ChanceVectorItem | null>(null);

  if (!data || data.total_events === 0) {
    return (
      <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5 text-xs text-zinc-500">
        No coordinate-level pass or spatial zone events recorded for this season.
      </div>
    );
  }

  const cx = 110;
  const cy = 110;
  const maxR = 82;
  const xt = data.expected_threat;
  const chanceVectors = data.chance_vectors ?? [];
  const pitchAccent = theme.pitchAccent ?? theme.accent;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
      {/* Left: 12-Sector Radial Pass Sonar */}
      <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5 lg:col-span-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
              12-Sector Directional Pass Sonar
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              {data.passes_analyzed ?? 0} vector passes · Wedge radius = volume, opacity = completion %
            </p>
          </div>
          <span className="rounded border border-white/10 bg-white/[0.03] px-2 py-0.5 font-mono-num text-[10px] text-zinc-400">
            ↑ Attack
          </span>
        </div>

        <div className="mt-4 flex flex-col items-center sm:flex-row sm:items-center sm:justify-between sm:gap-4">
          <svg
            viewBox="0 0 220 220"
            className="h-52 w-52 shrink-0 select-none"
            role="img"
            aria-label="Pass Sonar radial chart"
          >
            {/* Reference rings */}
            {[0.25, 0.5, 0.75, 1].map((frac) => (
              <circle
                key={frac}
                cx={cx}
                cy={cy}
                r={maxR * frac}
                fill="none"
                stroke={theme.mode === "light" ? "rgba(55,0,60,0.16)" : "rgba(255,255,255,0.08)"}
                strokeDasharray={frac === 1 ? undefined : "2 3"}
                strokeWidth={0.8}
              />
            ))}
            {/* Cardinal axes */}
            <line
              x1={cx}
              y1={cy - maxR}
              x2={cx}
              y2={cy + maxR}
              stroke={theme.mode === "light" ? "rgba(55,0,60,0.16)" : "rgba(255,255,255,0.08)"}
              strokeWidth={0.8}
            />
            <line
              x1={cx - maxR}
              y1={cy}
              x2={cx + maxR}
              y2={cy}
              stroke={theme.mode === "light" ? "rgba(55,0,60,0.16)" : "rgba(255,255,255,0.08)"}
              strokeWidth={0.8}
            />

            {/* 12 Directional Wedges */}
            {data.pass_sonar.map((b) => {
              if (b.count === 0) return null;
              const r = 12 + b.norm_volume * (maxR - 12);
              const startDeg = b.angle_deg - 13.5;
              const endDeg = b.angle_deg + 13.5;
              const comp = b.completion_pct ?? 75;
              const opacity = Math.max(0.28, Math.min(0.95, comp / 100));
              const isHover = hoveredBin?.bin === b.bin;
              return (
                <path
                  key={b.bin}
                  d={describeWedge(cx, cy, isHover ? Math.min(maxR + 3, r + 3) : r, startDeg, endDeg)}
                  fill={comp >= 78 ? theme.accent : theme.secondary}
                  fillOpacity={isHover ? 1 : opacity}
                  stroke={isHover ? "#ffffff" : theme.canvas}
                  strokeWidth={isHover ? 1.4 : 1}
                  className="cursor-pointer transition-all"
                  onMouseEnter={() => setHoveredBin(b)}
                  onMouseLeave={() => setHoveredBin(null)}
                />
              );
            })}

            {/* Center hub */}
            <circle cx={cx} cy={cy} r={10} fill={theme.canvas} stroke="rgba(255,255,255,0.22)" strokeWidth={1} />
            <circle cx={cx} cy={cy} r={2.5} fill={theme.accent} />

            {/* Cardinal labels */}
            {Object.entries(DIRECTION_LABELS).map(([degStr, label]) => {
              const deg = Number(degStr);
              const rad = ((deg - 90) * Math.PI) / 180;
              const lx = cx + (maxR + 15) * Math.cos(rad);
              const ly = cy + (maxR + 15) * Math.sin(rad);
              return (
                <text
                  key={deg}
                  x={lx}
                  y={ly + 3}
                  textAnchor="middle"
                  fill="#71717a"
                  fontSize="8.5"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {label}
                </text>
              );
            })}
          </svg>

          {/* Interactive Sector Readout */}
          <div className="mt-3 w-full space-y-2.5 sm:mt-0">
            <div className="rounded-md border border-white/[0.08] bg-[var(--theme-canvas)]/70 p-3 text-xs">
              <div className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
                {hoveredBin ? `Sector ${hoveredBin.angle_deg}°` : "Hover Sector to Inspect"}
              </div>
              {hoveredBin ? (
                <div className="mt-2 space-y-1.5 font-mono-num text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Volume</span>
                    <span className="font-semibold text-zinc-100">{hoveredBin.count} passes</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Completion</span>
                    <span style={{ color: theme.accent }} className="font-semibold">
                      {hoveredBin.completion_pct !== null ? `${hoveredBin.completion_pct}%` : "—"}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-zinc-400">Avg Length</span>
                    <span className="text-zinc-200">{hoveredBin.avg_length_m}m</span>
                  </div>
                </div>
              ) : (
                <div className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
                  Each 30° wedge aggregates verified StatsBomb pass vectors relative to attacking direction (0° = vertical forward).
                </div>
              )}
            </div>

            <div className="flex items-center justify-between rounded-md border border-white/[0.07] bg-black/20 px-3 py-2 text-[11px]">
              <span className="text-zinc-400">Zone 14 Entries</span>
              <span className="font-mono-num font-semibold text-zinc-100">
                {data.zone_14_actions}{" "}
                <span className="text-zinc-500">({data.zone_14_share_pct ?? 0}%)</span>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Right: 5-Lane Tactical Pitch Control & Vertical Thirds */}
      <div className="flex flex-col justify-between gap-5 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5 lg:col-span-7">
        {/* 5-Lane Width Breakdown */}
        <div>
          <div className="flex items-center justify-between">
            <div>
              <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
                5-Lane Positional Footprint (Pitch Width)
              </div>
              <p className="mt-0.5 text-[11px] text-zinc-400">
                Action share across wing, half-space, and central tactical corridors
              </p>
            </div>
            <span className="font-mono-num text-[11px] text-zinc-500">
              {data.total_events} events
            </span>
          </div>

          <div className="mt-4 space-y-2.5">
            {data.lanes.map((lane) => {
              const isHalfSpace = lane.lane.includes("Half-Space");
              const isCentral = lane.lane.includes("Central");
              return (
                <div key={lane.lane} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-300">{lane.lane}</span>
                    <span className="font-mono-num text-[11px] text-zinc-400">
                      <strong className="text-zinc-100">{lane.share_pct.toFixed(1)}%</strong> ·{" "}
                      {lane.count}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/[0.06]">
                    <div
                      className="h-full rounded-full transition-all duration-300"
                      style={{
                        width: `${Math.max(2, lane.share_pct)}%`,
                        backgroundColor: isHalfSpace
                          ? theme.accent
                          : isCentral
                            ? theme.secondary
                            : "rgba(244,244,245,0.45)",
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Pitch Thirds Breakdown */}
        <div className="border-t border-white/[0.07] pt-4">
          <div className="mb-2.5 font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
            Pitch Thirds Activity Distribution
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            {data.thirds.map((t, idx) => (
              <div
                key={t.third}
                className="rounded-md border border-white/[0.07] bg-[var(--theme-canvas)]/60 p-3"
              >
                <div className="text-[10px] text-zinc-500">{t.third}</div>
                <div
                  className="font-display font-mono-num mt-1 text-xl font-bold"
                  style={{ color: idx === 2 ? theme.accent : "#f4f4f5" }}
                >
                  {t.share_pct.toFixed(1)}%
                </div>
                <div className="font-mono-num text-[10px] text-zinc-500">{t.count} actions</div>
              </div>
            ))}
          </div>
        </div>
      </div>
      </div>

      {/* Expected Threat (xT) 12x8 Pitch Surface & Chance Creation / Assist Vectors */}
      {xt && (
        <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-4">
            <div>
              <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
                Expected Threat (xT) & Shot-Creating Origins
              </div>
              <p className="mt-0.5 text-[11px] text-zinc-400">
                {xt.model} · Deterministic value added across {xt.actions_evaluated} verified completed passes & progressive carries
              </p>
            </div>
            <div className="inline-flex rounded-md border border-[var(--theme-border)] bg-[var(--theme-canvas)] p-0.5 text-[11px]">
              <button
                onClick={() => setPitchOverlay("xt")}
                className={`rounded px-2.5 py-1 font-medium transition-colors ${
                  pitchOverlay === "xt" ? "theme-accent-bg" : "text-zinc-400 hover:text-zinc-100"
                }`}
              >
                xT Threat Grid (12×8)
              </button>
              <button
                onClick={() => setPitchOverlay("chances")}
                className={`rounded px-2.5 py-1 font-medium transition-colors ${
                  pitchOverlay === "chances"
                    ? "theme-accent-bg"
                    : "text-zinc-400 hover:text-zinc-100"
                }`}
              >
                Chance & Assist Vectors ({chanceVectors.length})
              </button>
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Left KPI Column */}
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4 lg:col-span-4 lg:grid-cols-2">
              <div className="rounded-md border border-white/[0.07] bg-[var(--theme-canvas)]/70 p-3">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">Total xT Added</div>
                <div
                  className="font-display font-mono-num mt-1 text-2xl font-bold"
                  style={{ color: theme.accent }}
                >
                  +{xt.xt_total_added.toFixed(2)}
                </div>
                <div className="font-mono-num text-[10px] text-zinc-500">Net {xt.xt_net >= 0 ? "+" : ""}{xt.xt_net.toFixed(2)}</div>
              </div>
              <div className="rounded-md border border-white/[0.07] bg-[var(--theme-canvas)]/70 p-3">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">xT / 90</div>
                <div className="font-display font-mono-num mt-1 text-2xl font-bold text-zinc-100">
                  {xt.xt_per_90 !== null ? `+${xt.xt_per_90.toFixed(3)}` : "—"}
                </div>
                <div className="font-mono-num text-[10px] text-zinc-500">Per 90 mins</div>
              </div>
              <div className="rounded-md border border-white/[0.07] bg-[var(--theme-canvas)]/70 p-3">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">Pass xT</div>
                <div className="font-display font-mono-num mt-1 text-xl font-bold" style={{ color: theme.secondary }}>
                  +{xt.xt_pass_added.toFixed(2)}
                </div>
                <div className="font-mono-num text-[10px] text-zinc-500">Ball distribution</div>
              </div>
              <div className="rounded-md border border-white/[0.07] bg-[var(--theme-canvas)]/70 p-3">
                <div className="text-[10px] uppercase tracking-wider text-zinc-500">Carry xT</div>
                <div className="font-display font-mono-num mt-1 text-xl font-bold text-zinc-200">
                  +{xt.xt_carry_added.toFixed(2)}
                </div>
                <div className="font-mono-num text-[10px] text-zinc-500">Ball carrying</div>
              </div>
              <div className="col-span-2 rounded-md border border-white/[0.07] bg-black/25 p-3 text-[11px] sm:col-span-4 lg:col-span-2">
                {pitchOverlay === "xt" ? (
                  hoveredCell ? (
                    <div className="space-y-1 font-mono-num">
                      <div className="text-[10px] uppercase text-zinc-500">
                        Zone ({hoveredCell.col + 1}, {hoveredCell.row + 1})
                      </div>
                      <div className="flex justify-between">
                        <span className="text-zinc-400">xT Added</span>
                        <span style={{ color: theme.accent }} className="font-semibold">
                          +{hoveredCell.xt_added.toFixed(3)}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-zinc-400">Threat Actions</span>
                        <span className="text-zinc-200">{hoveredCell.actions}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="text-zinc-500">
                      Hover any zone cell on the pitch to inspect exact xT generated from that corridor.
                    </div>
                  )
                ) : hoveredChance ? (
                  <div className="space-y-1 font-mono-num">
                    <div className="text-[10px] uppercase" style={{ color: hoveredChance.is_assist ? theme.accent : theme.secondary }}>
                      {hoveredChance.is_assist ? "GOAL ASSIST" : "KEY PASS"} · {hoveredChance.minute ?? "—"}&apos;
                    </div>
                    <div className="flex justify-between">
                      <span className="text-zinc-400">Shot xA</span>
                      <span className="font-semibold text-zinc-100">{hoveredChance.xa.toFixed(3)}</span>
                    </div>
                    {hoveredChance.recipient_name && (
                      <div className="flex justify-between">
                        <span className="text-zinc-400">Recipient</span>
                        <span className="truncate text-zinc-200">{hoveredChance.recipient_name}</span>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="text-zinc-500">
                    {chanceVectors.length} verified key passes & assists plotted from exact launch to reception coordinates. Hover any arrow.
                  </div>
                )}
              </div>
            </div>

            {/* Right Pitch SVG: 12x8 xT Grid OR Chance Creation Arrows */}
            <div className="lg:col-span-8">
              <svg
                viewBox="-2 -2 109 72"
                className="h-auto max-h-[340px] w-full rounded-lg border border-white/[0.08]"
                style={{ backgroundColor: theme.pitchBase }}
                role="img"
                aria-label="Expected Threat and Chance Creation pitch"
              >
                <defs>
                  <marker
                    id="chanceArrowAccent"
                    viewBox="0 0 10 10"
                    refX="7"
                    refY="5"
                    markerWidth="3.2"
                    markerHeight="3.2"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill={pitchAccent} />
                  </marker>
                  <marker
                    id="chanceArrowSec"
                    viewBox="0 0 10 10"
                    refX="7"
                    refY="5"
                    markerWidth="3"
                    markerHeight="3"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1.5 L 10 5 L 0 8.5 z" fill={theme.secondary} />
                  </marker>
                </defs>

                {/* 12x8 xT Grid Layer */}
                {pitchOverlay === "xt" && (
                  <g>
                    {xt.grid.map((cell) => {
                      const isHover =
                        hoveredCell?.col === cell.col && hoveredCell?.row === cell.row;
                      return (
                        <rect
                          key={`${cell.col}-${cell.row}`}
                          x={cell.x_start + 0.25}
                          y={cell.y_start + 0.25}
                          width={cell.width - 0.5}
                          height={cell.height - 0.5}
                          rx={0.5}
                          fill={pitchAccent}
                          fillOpacity={Math.max(0.1, Math.min(0.88, cell.intensity * 0.85))}
                          stroke={isHover ? "#ffffff" : "rgba(255,255,255,0.08)"}
                          strokeWidth={isHover ? 0.45 : 0.16}
                          className="cursor-pointer transition-opacity"
                          onMouseEnter={() => setHoveredCell(cell)}
                          onMouseLeave={() => setHoveredCell(null)}
                        />
                      );
                    })}
                  </g>
                )}

                {/* FIFA Pitch Markings */}
                <g fill="none" stroke="rgba(255,255,255,0.24)" strokeWidth={0.28}>
                  <rect x={0} y={0} width={105} height={68} />
                  <line x1={52.5} y1={0} x2={52.5} y2={68} />
                  <circle cx={52.5} cy={34} r={9.15} />
                  <rect x={0} y={13.84} width={16.5} height={40.32} />
                  <rect x={88.5} y={13.84} width={16.5} height={40.32} />
                  <rect x={99.5} y={24.84} width={5.5} height={18.32} />
                </g>

                {/* Chance Creation & Assist Vectors Layer */}
                {pitchOverlay === "chances" && (
                  <g>
                    {chanceVectors.map((cv) => {
                      const isHover = hoveredChance?.id === cv.id;
                      const color = cv.is_assist ? pitchAccent : theme.secondary;
                      return (
                        <g
                          key={cv.id}
                          className="cursor-pointer"
                          onMouseEnter={() => setHoveredChance(cv)}
                          onMouseLeave={() => setHoveredChance(null)}
                        >
                          <line
                            x1={cv.x}
                            y1={cv.y}
                            x2={cv.end_x}
                            y2={cv.end_y}
                            stroke={color}
                            strokeWidth={isHover ? 0.95 : cv.is_assist ? 0.65 : 0.38}
                            strokeOpacity={isHover ? 1 : cv.is_assist ? 0.95 : 0.62}
                            markerEnd={
                              cv.is_assist ? "url(#chanceArrowAccent)" : "url(#chanceArrowSec)"
                            }
                          />
                          <circle
                            cx={cv.x}
                            cy={cv.y}
                            r={cv.is_assist ? 0.9 : 0.6}
                            fill={color}
                            fillOpacity={0.9}
                          />
                        </g>
                      );
                    })}
                  </g>
                )}
              </svg>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
