import { useState } from "react";
import { ArrowUpRight, Bookmark, GitCompareArrows, Trash2, X } from "lucide-react";
import { resolveCompetitionTheme } from "../theme/competitionThemes";
import type { WatchlistItem } from "../types/api";

const TAG_OPTIONS = ["Priority Target", "Watch", "Value Gem", "Next Window"];

interface WatchlistDrawerProps {
  open: boolean;
  onClose: () => void;
  items: WatchlistItem[];
  onRemove: (playerId: number) => Promise<void>;
  onUpdate: (playerId: number, tag: string, note: string) => Promise<void>;
  onOpenPlayer: (playerId: number, competitionCode?: string | null) => void;
  onComparePlayers: (playerIds: number[]) => void;
}

export function WatchlistDrawer({
  open,
  onClose,
  items,
  onRemove,
  onUpdate,
  onOpenPlayer,
  onComparePlayers,
}: WatchlistDrawerProps) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [draftTag, setDraftTag] = useState("Priority Target");
  const [draftNote, setDraftNote] = useState("");
  const [savingId, setSavingId] = useState<number | null>(null);

  if (!open) return null;

  const startEdit = (item: WatchlistItem) => {
    setEditingId(item.player_id);
    setDraftTag(item.tag || "Priority Target");
    setDraftNote(item.note || "");
  };

  const handleSave = async (playerId: number) => {
    setSavingId(playerId);
    try {
      await onUpdate(playerId, draftTag, draftNote);
      setEditingId(null);
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-[var(--theme-border)] bg-[var(--theme-canvas)] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[var(--theme-border)] bg-[var(--theme-surface)] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Bookmark className="h-4 w-4 text-[var(--theme-accent)]" />
            <div>
              <h2 className="font-display text-sm font-bold tracking-wide text-zinc-100">
                SCOUTING WATCHLIST
              </h2>
              <p className="font-mono-num text-[10px] text-zinc-500">
                {items.length} saved target{items.length === 1 ? "" : "s"} · Persisted to SQLite
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close watchlist"
            className="rounded-md border border-white/10 bg-white/[0.04] p-1.5 text-zinc-400 hover:bg-white/[0.08] hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Compare Action Strip */}
        {items.length >= 2 && (
          <div className="border-b border-[var(--theme-border)] bg-[var(--theme-surface-2)]/70 px-5 py-3">
            <button
              onClick={() => {
                onComparePlayers(items.slice(0, 4).map((i) => i.player_id));
                onClose();
              }}
              className="theme-accent-bg flex w-full items-center justify-center gap-2 rounded-md px-3 py-2 text-xs font-semibold transition-opacity hover:opacity-90"
            >
              <GitCompareArrows className="h-3.5 w-3.5" />
              Compare Top {Math.min(4, items.length)} Shortlisted Players
            </button>
          </div>
        )}

        {/* Saved Items List */}
        <div className="flex-1 overflow-y-auto p-4">
          {items.length === 0 ? (
            <div className="rounded-lg border border-dashed border-white/15 bg-[var(--theme-surface)] p-6 text-center">
              <Bookmark className="mx-auto h-6 w-6 text-zinc-600" />
              <div className="mt-2 text-xs font-medium text-zinc-300">No players shortlisted yet</div>
              <p className="mt-1 text-[11px] leading-relaxed text-zinc-500">
                Click &ldquo;Save to Watchlist&rdquo; on any player dossier to build a persistent scouting shortlist with custom tags and notes.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {items.map((item) => {
                const ct = resolveCompetitionTheme(item.competition_code, item.competition_name);
                const isEditing = editingId === item.player_id;
                return (
                  <div
                    key={item.player_id}
                    className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        onClick={() => {
                          onOpenPlayer(item.player_id, item.competition_code);
                          onClose();
                        }}
                        className="group min-w-0 text-left"
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-1.5 w-1.5 shrink-0 rounded-full"
                            style={{ backgroundColor: ct.accent }}
                          />
                          <span className="truncate text-sm font-semibold text-zinc-100 group-hover:underline">
                            {item.player_name}
                          </span>
                          <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-zinc-500 group-hover:text-zinc-200" />
                        </div>
                        <div className="mt-0.5 font-mono-num text-[11px] text-zinc-400">
                          {item.position ?? "—"} · {item.team_name ?? "—"} ·{" "}
                          <span style={{ color: ct.accent }}>{ct.shortLabel}</span>
                        </div>
                      </button>

                      <button
                        onClick={() => onRemove(item.player_id)}
                        title="Remove from watchlist"
                        className="rounded p-1 text-zinc-500 hover:bg-rose-500/15 hover:text-rose-400"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {isEditing ? (
                      <div className="mt-3 space-y-2 border-t border-white/[0.07] pt-3">
                        <div className="flex flex-wrap gap-1.5">
                          {TAG_OPTIONS.map((t) => (
                            <button
                              key={t}
                              onClick={() => setDraftTag(t)}
                              className={`rounded px-2 py-0.5 font-mono-num text-[10px] font-medium ${
                                draftTag === t
                                  ? "theme-accent-bg"
                                  : "border border-white/10 bg-white/[0.03] text-zinc-400 hover:text-zinc-200"
                              }`}
                            >
                              {t}
                            </button>
                          ))}
                        </div>
                        <textarea
                          value={draftNote}
                          onChange={(e) => setDraftNote(e.target.value)}
                          rows={2}
                          placeholder="Add tactical fit or transfer note..."
                          className="w-full rounded border border-white/15 bg-[var(--theme-canvas)] px-2.5 py-1.5 text-xs text-zinc-200 outline-none focus:border-white/30"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            onClick={() => setEditingId(null)}
                            className="rounded px-2.5 py-1 text-[11px] text-zinc-400 hover:text-zinc-200"
                          >
                            Cancel
                          </button>
                          <button
                            disabled={savingId === item.player_id}
                            onClick={() => handleSave(item.player_id)}
                            className="theme-accent-bg rounded px-2.5 py-1 text-[11px] font-semibold disabled:opacity-50"
                          >
                            {savingId === item.player_id ? "Saving..." : "Save"}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-2.5">
                        <div className="min-w-0">
                          <span
                            className="inline-block rounded border px-1.5 py-0.5 font-mono-num text-[10px] font-medium"
                            style={{
                              backgroundColor: ct.accentSoft,
                              borderColor: ct.accentBorder,
                              color: ct.accent,
                            }}
                          >
                            {item.tag}
                          </span>
                          {item.note && (
                            <p className="mt-1.5 line-clamp-2 text-[11px] text-zinc-400">
                              {item.note}
                            </p>
                          )}
                        </div>
                        <button
                          onClick={() => startEdit(item)}
                          className="shrink-0 rounded border border-white/10 bg-white/[0.03] px-2 py-1 text-[10px] text-zinc-400 hover:border-white/25 hover:text-zinc-100"
                        >
                          Edit note
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
