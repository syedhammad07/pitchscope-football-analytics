import type { CanonicalPosition, PlayerSeasonDashboardResponse, ShotItem } from "../types/api";

interface MetricRowDef {
  key: string;
  label: string;
  source: "totals" | "position";
  suffix?: string;
  decimals?: number;
  isRate?: boolean; // already a percentage or per-90 or ratio
  refMax?: number; // visual scale ceiling for proportion bar
}

const POSITION_TELEMETRY: Record<CanonicalPosition, MetricRowDef[]> = {
  GK: [
    { key: "clean_sheet", label: "Clean Sheets", source: "position", refMax: 18 },
    { key: "gk_saves", label: "Total Saves", source: "position", refMax: 110 },
    { key: "gk_save_pct", label: "Save Percentage", source: "position", suffix: "%", decimals: 1, isRate: true, refMax: 100 },
    { key: "gk_goals_conceded", label: "Goals Conceded", source: "position", refMax: 50 },
    { key: "gk_shots_on_target_faced", label: "Shots on Target Faced", source: "position", refMax: 140 },
    { key: "gk_xg_faced_all_shots", label: "Pre-Shot xG Faced", source: "position", decimals: 2, refMax: 50 },
    { key: "gk_sweeper_actions", label: "Sweeper Actions", source: "position", refMax: 25 },
    { key: "pass_accuracy_pct", label: "Distribution Accuracy", source: "position", suffix: "%", decimals: 1, isRate: true, refMax: 100 },
    { key: "long_ball_accuracy_pct", label: "Long-Ball Accuracy", source: "position", suffix: "%", decimals: 1, isRate: true, refMax: 100 },
  ],
  CB: [
    { key: "tackles", label: "Tackles Attempted", source: "position", refMax: 75 },
    { key: "tackles_won", label: "Tackles Won", source: "position", refMax: 55 },
    { key: "interceptions", label: "Interceptions", source: "position", refMax: 60 },
    { key: "clearances", label: "Clearances", source: "position", refMax: 160 },
    { key: "blocks", label: "Blocks", source: "position", refMax: 60 },
    { key: "aerial_duels_won", label: "Aerial Duels Won", source: "position", refMax: 90 },
    { key: "pass_accuracy_pct", label: "Pass Accuracy", source: "position", suffix: "%", decimals: 1, isRate: true, refMax: 100 },
    { key: "progressive_passes", label: "Progressive Passes", source: "position", refMax: 180 },
    { key: "progressive_carries", label: "Progressive Carries", source: "position", refMax: 100 },
    { key: "errors", label: "Errors", source: "position", refMax: 5 },
  ],
  FB: [
    { key: "progressive_passes", label: "Progressive Passes", source: "position", refMax: 200 },
    { key: "progressive_carries", label: "Progressive Carries", source: "position", refMax: 160 },
    { key: "crosses_completed", label: "Successful Crosses", source: "position", refMax: 55 },
    { key: "key_passes", label: "Key Passes", source: "totals", refMax: 75 },
    { key: "total_xa", label: "Expected Assists (xA)", source: "totals", decimals: 2, refMax: 10 },
    { key: "assists", label: "Assists", source: "totals", refMax: 14 },
    { key: "tackles", label: "Tackles", source: "position", refMax: 80 },
    { key: "interceptions", label: "Interceptions", source: "position", refMax: 55 },
    { key: "ball_recoveries", label: "Ball Recoveries", source: "position", refMax: 200 },
  ],
  CDM: [
    { key: "pass_accuracy_pct", label: "Pass Accuracy", source: "position", suffix: "%", decimals: 1, isRate: true, refMax: 100 },
    { key: "progressive_passes", label: "Progressive Passes", source: "position", refMax: 250 },
    { key: "passes_into_final_third", label: "Final-Third Passes", source: "position", refMax: 200 },
    { key: "progressive_carries", label: "Progressive Carries", source: "position", refMax: 120 },
    { key: "ball_recoveries", label: "Ball Recoveries", source: "position", refMax: 240 },
    { key: "tackles", label: "Tackles", source: "position", refMax: 90 },
    { key: "interceptions", label: "Interceptions", source: "position", refMax: 65 },
    { key: "pressures", label: "Pressures Applied", source: "position", refMax: 600 },
    { key: "key_passes", label: "Key Passes", source: "totals", refMax: 50 },
  ],
  CM: [
    { key: "pass_accuracy_pct", label: "Pass Accuracy", source: "position", suffix: "%", decimals: 1, isRate: true, refMax: 100 },
    { key: "progressive_passes", label: "Progressive Passes", source: "position", refMax: 220 },
    { key: "progressive_carries", label: "Progressive Carries", source: "position", refMax: 140 },
    { key: "passes_into_final_third", label: "Final-Third Passes", source: "position", refMax: 180 },
    { key: "key_passes", label: "Key Passes", source: "totals", refMax: 75 },
    { key: "total_xa", label: "Expected Assists (xA)", source: "totals", decimals: 2, refMax: 9 },
    { key: "ball_recoveries", label: "Ball Recoveries", source: "position", refMax: 220 },
    { key: "tackles", label: "Tackles", source: "position", refMax: 80 },
    { key: "interceptions", label: "Interceptions", source: "position", refMax: 55 },
  ],
  CAM: [
    { key: "progressive_passes", label: "Progressive Passes", source: "position", refMax: 200 },
    { key: "progressive_carries", label: "Progressive Carries", source: "position", refMax: 160 },
    { key: "key_passes", label: "Key Passes", source: "totals", refMax: 85 },
    { key: "passes_into_box", label: "Passes into Penalty Box", source: "position", refMax: 95 },
    { key: "through_balls", label: "Through Balls", source: "position", refMax: 25 },
    { key: "dribbles_completed", label: "Successful Dribbles", source: "position", refMax: 80 },
    { key: "take_on_success_pct", label: "Take-On Success", source: "position", suffix: "%", decimals: 1, isRate: true, refMax: 100 },
    { key: "touches_in_box", label: "Touches in Box", source: "position", refMax: 420 },
    { key: "pressures", label: "Pressures Applied", source: "position", refMax: 700 },
  ],
  W: [
    { key: "dribbles_completed", label: "Successful Dribbles", source: "position", refMax: 90 },
    { key: "take_on_success_pct", label: "Take-On Success", source: "position", suffix: "%", decimals: 1, isRate: true, refMax: 100 },
    { key: "progressive_carries", label: "Progressive Carries", source: "position", refMax: 170 },
    { key: "touches_in_box", label: "Touches in Box", source: "position", refMax: 350 },
    { key: "key_passes", label: "Key Passes", source: "totals", refMax: 75 },
    { key: "crosses_completed", label: "Successful Crosses", source: "position", refMax: 45 },
    { key: "shots_on_target", label: "Shots on Target", source: "position", refMax: 45 },
    { key: "xg_per_shot", label: "xG per Shot", source: "totals", decimals: 3, isRate: true, refMax: 0.25 },
    { key: "pressures", label: "Pressures Applied", source: "position", refMax: 600 },
  ],
  ST: [
    { key: "shots", label: "Total Shots", source: "totals", refMax: 110 },
    { key: "shots_on_target", label: "Shots on Target", source: "position", refMax: 55 },
    { key: "xg_per_shot", label: "xG per Shot", source: "totals", decimals: 3, isRate: true, refMax: 0.28 },
    { key: "goals_per_90", label: "Goals / 90", source: "totals", decimals: 2, isRate: true, refMax: 1.1 },
    { key: "xg_per_90", label: "xG / 90", source: "totals", decimals: 2, isRate: true, refMax: 1.0 },
    { key: "touches_in_box", label: "Touches in Penalty Box", source: "position", refMax: 320 },
    { key: "key_passes", label: "Key Passes", source: "totals", refMax: 45 },
    { key: "aerial_duels_won", label: "Aerial Duels Won", source: "position", refMax: 60 },
    { key: "pressures", label: "Pressures Applied", source: "position", refMax: 500 },
  ],
};

function fmt(val: number | null | undefined, decimals = 0, suffix = ""): string {
  if (val === null || val === undefined) return "N/A";
  return `${decimals > 0 ? val.toFixed(decimals) : Math.round(val)}${suffix}`;
}

export function ShotOutcomeBar({ shots }: { shots: ShotItem[] }) {
  if (!shots.length) return null;
  const counts = {
    Goal: shots.filter((s) => s.outcome === "Goal").length,
    Saved: shots.filter((s) => s.outcome === "Saved").length,
    Blocked: shots.filter((s) => s.outcome === "Blocked").length,
    Missed: shots.filter((s) => s.outcome === "Missed" || s.outcome === "Other").length,
  };
  const total = shots.length;
  const segments = [
    { key: "Goal", label: "Goals", count: counts.Goal, color: "var(--theme-accent)" },
    { key: "Saved", label: "Saved", count: counts.Saved, color: "#38bdf8" },
    { key: "Blocked", label: "Blocked", count: counts.Blocked, color: "#52525b" },
    { key: "Missed", label: "Off Target", count: counts.Missed, color: "#fb7185" },
  ];

  return (
    <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-4">
      <div className="mb-2.5 flex items-center justify-between text-xs">
        <span className="font-medium text-zinc-200">Shot Outcome Breakdown</span>
        <span className="font-mono-num text-[11px] text-zinc-400">
          {total} total · {((counts.Goal / total) * 100).toFixed(1)}% conversion
        </span>
      </div>
      <div className="flex h-2 w-full overflow-hidden rounded-full bg-zinc-900">
        {segments.map((seg) =>
          seg.count > 0 ? (
            <div
              key={seg.key}
              style={{
                width: `${(seg.count / total) * 100}%`,
                backgroundColor: seg.color,
              }}
              title={`${seg.label}: ${seg.count}`}
            />
          ) : null
        )}
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-[11px] text-zinc-400">
        {segments.map((seg) => (
          <span key={seg.key} className="inline-flex items-center gap-1.5 font-mono-num">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: seg.color }} />
            <span className="text-zinc-300">{seg.label}</span>
            <span className="text-zinc-500">{seg.count}</span>
          </span>
        ))}
      </div>
    </div>
  );
}

export function PositionMetricsGrid({
  dashboard,
}: {
  dashboard: PlayerSeasonDashboardResponse;
}) {
  const pos: CanonicalPosition = dashboard.position_evaluated ?? "ST";
  const defs = POSITION_TELEMETRY[pos] ?? POSITION_TELEMETRY.ST;
  const mins = dashboard.season_totals.minutes_played ?? 0;

  return (
    <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]">
      <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
            {dashboard.position_label ?? pos} Telemetry
          </h3>
          <p className="mt-0.5 text-[11px] text-zinc-500">
            Season volume and per-90 normalized output
          </p>
        </div>
        <span className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
          Total / Per 90
        </span>
      </div>

      <div className="divide-y divide-white/[0.06]">
        {defs.map((d) => {
          const raw =
            d.source === "totals"
              ? (dashboard.season_totals as unknown as Record<string, number | null>)[d.key]
              : dashboard.position_metrics[d.key];
          const per90 =
            !d.isRate && typeof raw === "number" && mins > 0
              ? (raw / mins) * 90
              : null;
          const pct =
            typeof raw === "number" && d.refMax
              ? Math.max(2, Math.min(100, (raw / d.refMax) * 100))
              : 0;

          return (
            <div
              key={d.key}
              className="grid grid-cols-12 items-center gap-2 px-4 py-2.5 text-xs transition-colors hover:bg-white/[0.02]"
            >
              <div className="col-span-5 truncate text-zinc-300">{d.label}</div>
              <div className="col-span-3">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                  {typeof raw === "number" && raw > 0 && (
                    <div
                      className="h-full rounded-full bg-zinc-300/80"
                      style={{ width: `${pct}%` }}
                    />
                  )}
                </div>
              </div>
              <div className="col-span-2 text-right font-mono-num font-semibold text-zinc-100">
                {fmt(raw, d.decimals ?? 0, d.suffix ?? "")}
              </div>
              <div className="col-span-2 text-right font-mono-num text-[11px] text-zinc-500">
                {per90 !== null ? per90.toFixed(2) : "—"}
              </div>
            </div>
          );
        })}
      </div>

      {dashboard.unavailable_metrics.length > 0 && (
        <div className="border-t border-white/[0.07] bg-white/[0.02] px-4 py-2.5 text-[11px] text-zinc-400">
          <span className="font-medium text-zinc-300">Unavailable in {dashboard.provenance.source}:</span>{" "}
          {dashboard.unavailable_metrics.join(", ")}
        </div>
      )}
    </div>
  );
}
