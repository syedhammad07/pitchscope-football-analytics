import { useEffect, useState } from "react";
import { ArrowUpRight, Sparkles } from "lucide-react";
import { api } from "../api/client";
import type { CompetitionTheme } from "../theme/competitionThemes";
import { resolveCompetitionTheme } from "../theme/competitionThemes";
import type { BestXIResponse, SyncedCompetitionItem } from "../types/api";
import { ordinal } from "../utils/format";

interface BestXIWorkspaceProps {
  competitions: SyncedCompetitionItem[];
  competitionFilter: string;
  onCompetitionFilterChange: (code: string) => void;
  onOpenPlayer: (playerId: number, competitionCode?: string | null) => void;
  theme: CompetitionTheme;
}

const FORMATIONS = ["4-3-3", "4-2-3-1", "3-4-2-1"];
const MIN_MINUTE_OPTIONS = [180, 270, 450, 900];

function initials(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function shortSurname(name: string): string {
  const parts = name.trim().split(/\s+/);
  if (parts.length <= 1) return name;
  const last = parts[parts.length - 1];
  return last.length <= 14 ? last : `${last.slice(0, 12)}…`;
}

export function BestXIWorkspace({
  competitions,
  competitionFilter,
  onCompetitionFilterChange,
  onOpenPlayer,
  theme,
}: BestXIWorkspaceProps) {
  const [formation, setFormation] = useState("4-3-3");
  const [minMinutes, setMinMinutes] = useState(270);
  const [data, setData] = useState<BestXIResponse | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    api
      .getBestXI({
        competition_code: competitionFilter || undefined,
        formation,
        min_minutes: minMinutes,
      })
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [competitionFilter, formation, minMinutes]);

  const activeTheme = competitionFilter
    ? resolveCompetitionTheme(competitionFilter)
    : theme;

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col justify-between gap-4 border-b border-[var(--theme-border)] pb-5 lg:flex-row lg:items-end">
        <div>
          <div className="flex items-center gap-2 font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
            <Sparkles className="h-3.5 w-3.5" style={{ color: activeTheme.accent }} />
            Statistically Optimal Best XI · Positional Peer Percentile Engine
          </div>
          <h1 className="font-display mt-1.5 text-3xl font-bold text-zinc-50">
            {data?.competition_name ?? "Best XI"} · {formation}
          </h1>
          <p className="mt-1 text-xs text-zinc-400">
            Data-driven starting XI weighted 80% by role-specific composite peer percentile and 20% by playing-time reliability.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Competition Selector */}
          <select
            value={competitionFilter}
            onChange={(e) => onCompetitionFilterChange(e.target.value)}
            aria-label="Best XI competition"
            className="rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface)] px-3 py-1.5 text-xs text-zinc-200 outline-none"
          >
            <option value="">All Synced Competitions</option>
            {competitions.map((c) => (
              <option key={`${c.code}-${c.season_year}`} value={c.code}>
                {c.name} ({c.season_label})
              </option>
            ))}
          </select>

          {/* Formation Switcher */}
          <div className="inline-flex rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface)] p-0.5 text-xs">
            {FORMATIONS.map((f) => (
              <button
                key={f}
                onClick={() => setFormation(f)}
                className={`rounded px-2.5 py-1 font-mono-num text-[11px] font-semibold transition-colors ${
                  formation === f ? "theme-accent-bg" : "text-zinc-400 hover:text-zinc-100"
                }`}
              >
                {f}
              </button>
            ))}
          </div>

          {/* Min Minutes Filter */}
          <select
            value={minMinutes}
            onChange={(e) => setMinMinutes(Number(e.target.value))}
            aria-label="Minimum minutes"
            className="rounded-md border border-[var(--theme-border)] bg-[var(--theme-surface)] px-2.5 py-1.5 font-mono-num text-[11px] text-zinc-200 outline-none"
          >
            {MIN_MINUTE_OPTIONS.map((m) => (
              <option key={m} value={m}>
                Min {m}&apos;
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Aggregate KPI Strip */}
      {data && (
        <div className="grid grid-cols-2 divide-x divide-[var(--theme-border)] rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] py-3.5 sm:grid-cols-5">
          <div className="px-4">
            <div className="text-[11px] text-zinc-500">Avg Role Percentile</div>
            <div className="font-display font-mono-num mt-0.5 text-2xl font-bold" style={{ color: activeTheme.accent }}>
              {data.avg_composite_percentile !== null ? ordinal(data.avg_composite_percentile) : "—"}
            </div>
          </div>
          <div className="px-4">
            <div className="text-[11px] text-zinc-500">Combined Goals</div>
            <div className="font-display font-mono-num mt-0.5 text-2xl font-bold text-zinc-100">
              {data.total_goals}
            </div>
          </div>
          <div className="px-4">
            <div className="text-[11px] text-zinc-500">Combined Assists</div>
            <div className="font-display font-mono-num mt-0.5 text-2xl font-bold text-zinc-100">
              {data.total_assists}
            </div>
          </div>
          <div className="px-4">
            <div className="text-[11px] text-zinc-500">Combined xG</div>
            <div className="font-display font-mono-num mt-0.5 text-2xl font-bold" style={{ color: activeTheme.secondary }}>
              {data.total_xg.toFixed(1)}
            </div>
          </div>
          <div className="px-4">
            <div className="text-[11px] text-zinc-500">Combined xA</div>
            <div className="font-display font-mono-num mt-0.5 text-2xl font-bold text-zinc-200">
              {data.total_xa.toFixed(1)}
            </div>
          </div>
        </div>
      )}

      {/* Main Split: Broadcast Vertical Tactical Pitch + Roster Ledger */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Tactical Formation Pitch */}
        <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-4 xl:col-span-7">
          <div className="mb-3 flex items-center justify-between text-[11px]">
            <span className="font-mono-num uppercase tracking-wider text-zinc-400">
              Broadcast Tactical Shape · {formation}
            </span>
            <span className="font-mono-num text-[10px] text-zinc-500">
              Click any player node to inspect dossier
            </span>
          </div>

          <div
            className="theme-pitch-stage relative mx-auto aspect-[3/4] w-full max-w-[560px] overflow-hidden rounded-lg border border-white/[0.1]"
            style={{ backgroundColor: activeTheme.pitchBase }}
          >
            {/* Vertical FIFA Pitch SVG Background */}
            <svg
              viewBox="0 0 100 133.33"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              {/* Mow Stripes */}
              {Array.from({ length: 10 }).map((_, idx) => (
                <rect
                  key={idx}
                  x={0}
                  y={idx * 13.333}
                  width={100}
                  height={13.333}
                  fill={idx % 2 === 0 ? activeTheme.pitchStripe : "transparent"}
                />
              ))}

              {/* Competition Watermark inside Center Circle */}
              <text
                x="50"
                y="67.5"
                textAnchor="middle"
                fill="rgba(255,255,255,0.06)"
                fontSize="5.2"
                fontWeight="700"
                letterSpacing="1.2"
                fontFamily="Space Grotesk, sans-serif"
              >
                {activeTheme.shortLabel}
              </text>

              {/* Chalk Markings */}
              <g fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="0.45">
                <rect x="3" y="3" width="94" height="127.33" />
                <line x1="3" y1="66.66" x2="97" y2="66.66" />
                <circle cx="50" cy="66.66" r="11.5" />
                <circle cx="50" cy="66.66" r="0.6" fill="rgba(255,255,255,0.35)" />
                {/* Top Attacking Penalty Area */}
                <rect x="21" y="3" width="58" height="20.5" />
                <rect x="36" y="3" width="28" height="7" />
                <path d="M 39 23.5 A 11.5 11.5 0 0 0 61 23.5" />
                {/* Bottom Defending Penalty Area */}
                <rect x="21" y="109.83" width="58" height="20.5" />
                <rect x="36" y="123.33" width="28" height="7" />
                <path d="M 39 109.83 A 11.5 11.5 0 0 1 61 109.83" />
              </g>
            </svg>

            {/* 11 Interactive Player Nodes */}
            {loading && !data ? (
              <div className="flex h-full items-center justify-center font-mono-num text-xs text-zinc-500">
                COMPUTING OPTIMAL XI...
              </div>
            ) : (
              data?.lineup.map((slot) => {
                const clickable = slot.player_id !== null;
                return (
                  <button
                    key={slot.slot}
                    disabled={!clickable}
                    onClick={() =>
                      slot.player_id && onOpenPlayer(slot.player_id, slot.competition_code)
                    }
                    style={{
                      left: `${slot.x}%`,
                      top: `${slot.y}%`,
                    }}
                    className="group absolute -translate-x-1/2 -translate-y-1/2 text-center focus:outline-none disabled:cursor-default"
                  >
                    <div className="relative mx-auto flex h-11 w-11 items-center justify-center rounded-full border-2 font-display text-xs font-bold shadow-lg transition-transform duration-150 group-hover:scale-110"
                      style={{
                        backgroundColor: activeTheme.mode === "light" ? "#37003c" : activeTheme.surface2,
                        borderColor: clickable
                          ? (activeTheme.pitchAccent ?? activeTheme.accent)
                          : "rgba(255,255,255,0.2)",
                        color: "#ffffff",
                      }}
                    >
                      {clickable ? initials(slot.player_name) : "—"}
                      {slot.composite_percentile !== null && (
                        <span
                          className="absolute -right-2 -top-1.5 rounded-full px-1.5 py-0.5 font-mono-num text-[9px] font-bold shadow"
                          style={{
                            backgroundColor: activeTheme.pitchAccent ?? activeTheme.accent,
                            color: activeTheme.mode === "light" ? "#37003c" : activeTheme.accentInk,
                          }}
                        >
                          {Math.round(slot.composite_percentile)}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 rounded border border-white/[0.1] bg-[#09090b]/90 px-2 py-0.5 backdrop-blur-sm">
                      <div className="max-w-[104px] truncate text-[11px] font-semibold text-zinc-100 group-hover:text-white">
                        {shortSurname(slot.player_name)}
                      </div>
                      <div className="font-mono-num text-[9px] text-zinc-400">
                        {slot.slot}
                        {slot.team_name ? ` · ${slot.team_name.slice(0, 10)}` : ""}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Starting XI Telemetry Ledger */}
        <div className="overflow-hidden rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] xl:col-span-5">
          <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
              Selected XI Breakdown
            </span>
            <span className="font-mono-num text-[10px] text-zinc-500">
              {loading ? "Refreshing..." : "11 Tactical Slots"}
            </span>
          </div>
          <div className="divide-y divide-white/[0.05]">
            {data?.lineup.map((slot) => (
              <div
                key={slot.slot}
                onClick={() =>
                  slot.player_id && onOpenPlayer(slot.player_id, slot.competition_code)
                }
                className={`flex items-center justify-between gap-3 px-4 py-2.5 text-xs transition-colors ${
                  slot.player_id ? "cursor-pointer hover:bg-white/[0.03]" : "opacity-50"
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="w-12 shrink-0 rounded border border-white/10 bg-black/25 py-0.5 text-center font-mono-num text-[10px] font-semibold"
                    style={{ color: activeTheme.accent }}
                  >
                    {slot.slot}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate font-medium text-zinc-100">{slot.player_name}</div>
                    <div className="truncate text-[11px] text-zinc-500">
                      {slot.team_name ?? "—"}
                      {slot.archetype ? ` · ${slot.archetype}` : ""}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-3 font-mono-num text-[11px]">
                  <div className="text-right">
                    <div className="font-semibold text-zinc-200">
                      {slot.composite_percentile !== null
                        ? `${ordinal(slot.composite_percentile)} pct`
                        : "—"}
                    </div>
                    <div className="text-[10px] text-zinc-500">
                      {slot.minutes}&apos; · {slot.goals}G {slot.assists}A
                    </div>
                  </div>
                  {slot.player_id && <ArrowUpRight className="h-3.5 w-3.5 text-zinc-500" />}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
