import { useEffect, useRef, useState } from "react";
import { CornerDownLeft, Search, X } from "lucide-react";
import {
  COMPETITION_ORDER,
  COMPETITION_THEMES,
  resolveCompetitionTheme,
} from "../theme/competitionThemes";
import type { CanonicalPosition, PlayerSearchResult, SyncedCompetitionItem } from "../types/api";

const ALL_POSITIONS: CanonicalPosition[] = ["GK", "CB", "FB", "CDM", "CM", "CAM", "W", "ST"];

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  query: string;
  onQueryChange: (q: string) => void;
  posFilter: string;
  onPosFilterChange: (pos: string) => void;
  leagueFilter: string;
  onLeagueFilterChange: (code: string) => void;
  competitions: SyncedCompetitionItem[];
  players: PlayerSearchResult[];
  selectedPlayerId: number | null;
  onSelectPlayer: (id: number, compCode?: string | null) => void;
}

export function CommandPalette({
  open,
  onClose,
  query,
  onQueryChange,
  posFilter,
  onPosFilterChange,
  leagueFilter,
  onLeagueFilterChange,
  competitions,
  players,
  selectedPlayerId,
  onSelectPlayer,
}: CommandPaletteProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open, query, posFilter, leagueFilter]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setActiveIndex((i) => Math.min(i + 1, Math.max(0, players.length - 1)));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setActiveIndex((i) => Math.max(0, i - 1));
      } else if (e.key === "Enter" && players[activeIndex]) {
        e.preventDefault();
        const chosen = players[activeIndex];
        onSelectPlayer(chosen.id, leagueFilter || chosen.latest_competition_code);
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, players, activeIndex, leagueFilter, onSelectPlayer, onClose]);

  if (!open) return null;

  const orderedComps = [...competitions].sort((a, b) => {
    const ia = COMPETITION_ORDER.indexOf(a.code);
    const ib = COMPETITION_ORDER.indexOf(b.code);
    return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 px-4 pt-[8vh] backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="theme-surface w-full max-w-2xl overflow-hidden rounded-xl border shadow-[0_24px_80px_rgba(0,0,0,0.85)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Search Input */}
        <div className="flex items-center gap-3 border-b border-white/10 px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-zinc-500" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder="Search any player across Top 5 Leagues, World Cup, Euro & Copa América..."
            className="w-full bg-transparent text-sm text-zinc-100 placeholder-zinc-500 outline-none"
          />
          {query && (
            <button
              onClick={() => onQueryChange("")}
              className="text-zinc-500 hover:text-zinc-200"
              aria-label="Clear search"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <kbd className="rounded border border-white/10 bg-white/[0.04] px-1.5 py-0.5 font-mono-num text-[10px] text-zinc-400">
            ESC
          </kbd>
        </div>

        {/* League & Tournament Filter Strip (with official color dots!) */}
        <div className="flex items-center gap-1.5 overflow-x-auto border-b border-white/[0.07] bg-black/25 px-4 py-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <button
            onClick={() => onLeagueFilterChange("")}
            className={`shrink-0 rounded px-2 py-0.5 font-mono-num text-[10px] font-semibold transition-colors ${
              leagueFilter === ""
                ? "theme-accent-bg"
                : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
            }`}
          >
            ALL LEAGUES
          </button>
          {orderedComps.map((c) => {
            const t = resolveCompetitionTheme(c.code, c.name);
            const active = leagueFilter === c.code;
            return (
              <button
                key={`${c.code}-${c.season_year}`}
                onClick={() => onLeagueFilterChange(active ? "" : c.code)}
                style={
                  active
                    ? { backgroundColor: t.accent, color: t.accentInk }
                    : undefined
                }
                className={`inline-flex shrink-0 items-center gap-1.5 rounded px-2 py-0.5 font-mono-num text-[10px] font-semibold transition-colors ${
                  active ? "" : "text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
                }`}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: active ? t.accentInk : t.accent }}
                />
                {t.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Position Filter Strip */}
        <div className="flex items-center gap-1 overflow-x-auto border-b border-white/[0.07] bg-black/15 px-4 py-1.5">
          <button
            onClick={() => onPosFilterChange("")}
            className={`rounded px-2 py-0.5 font-mono-num text-[10px] font-medium transition-colors ${
              posFilter === ""
                ? "bg-white/15 text-white"
                : "text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200"
            }`}
          >
            ALL POS
          </button>
          {ALL_POSITIONS.map((pos) => (
            <button
              key={pos}
              onClick={() => onPosFilterChange(posFilter === pos ? "" : pos)}
              className={`rounded px-2 py-0.5 font-mono-num text-[10px] font-medium transition-colors ${
                posFilter === pos
                  ? "bg-white/15 text-white"
                  : "text-zinc-500 hover:bg-white/[0.06] hover:text-zinc-200"
              }`}
            >
              {pos}
            </button>
          ))}
        </div>

        {/* Results */}
        <div className="max-h-[360px] overflow-y-auto py-1.5">
          {players.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-zinc-500">
              No players match &ldquo;{query}&rdquo; in the selected filter.
            </div>
          ) : (
            players.map((p, idx) => {
              const isHighlighted = idx === activeIndex;
              const isSelected = p.id === selectedPlayerId;
              const pTheme =
                COMPETITION_THEMES[p.latest_competition_code || ""] ??
                resolveCompetitionTheme(p.latest_competition_code, p.latest_competition_name);
              return (
                <button
                  key={p.id}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => {
                    onSelectPlayer(p.id, leagueFilter || p.latest_competition_code);
                    onClose();
                  }}
                  className={`flex w-full items-center justify-between px-4 py-2.5 text-left transition-colors ${
                    isHighlighted ? "bg-white/[0.08]" : "hover:bg-white/[0.04]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="w-9 shrink-0 rounded border border-white/10 bg-white/[0.03] py-0.5 text-center font-mono-num text-[10px] font-semibold text-zinc-300">
                      {p.primary_position ?? "—"}
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-zinc-100">
                          {p.full_name}
                        </span>
                        {isSelected && (
                          <span
                            className="h-1.5 w-1.5 rounded-full"
                            style={{ backgroundColor: "var(--theme-accent)" }}
                          />
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 truncate text-xs text-zinc-500">
                        <span>{p.current_team ?? "Club N/A"}</span>
                        {p.latest_competition_name && (
                          <>
                            <span>·</span>
                            <span className="inline-flex items-center gap-1 font-mono-num text-[10px]" style={{ color: pTheme.accent }}>
                              <span
                                className="h-1.5 w-1.5 rounded-full"
                                style={{ backgroundColor: pTheme.accent }}
                              />
                              {pTheme.shortLabel}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-4 font-mono-num text-xs text-zinc-400">
                    {p.latest_goals !== null && p.primary_position !== "GK" && (
                      <span>{p.latest_goals}G</span>
                    )}
                    {p.latest_minutes !== null && (
                      <span className="text-zinc-500">{p.latest_minutes}&apos;</span>
                    )}
                    {isHighlighted && <CornerDownLeft className="h-3.5 w-3.5 text-zinc-400" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex items-center justify-between border-t border-white/[0.07] bg-black/25 px-4 py-2 text-[11px] text-zinc-500">
          <span>↑↓ Navigate • ↵ Select player (auto-switches league theme)</span>
          <span className="font-mono-num">{players.length} shown</span>
        </div>
      </div>
    </div>
  );
}
