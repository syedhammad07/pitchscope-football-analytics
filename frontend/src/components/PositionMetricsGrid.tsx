import type { CanonicalPosition, PlayerSeasonDashboardResponse } from "../types/api";

interface MetricDef {
  key: string;
  label: string;
  source: "totals" | "position";
  suffix?: string;
  decimals?: number;
}

const POSITION_METRIC_SETS: Record<CanonicalPosition, MetricDef[]> = {
  GK: [
    { key: "clean_sheet", label: "Clean Sheets", source: "position" },
    { key: "gk_saves", label: "Saves", source: "position" },
    { key: "gk_save_pct", label: "Save %", source: "position", suffix: "%", decimals: 1 },
    { key: "gk_goals_conceded", label: "Goals Conceded", source: "position" },
    { key: "gk_shots_on_target_faced", label: "SoT Faced", source: "position" },
    { key: "gk_xg_faced_all_shots", label: "Pre-Shot xG Faced", source: "position", decimals: 2 },
    { key: "gk_sweeper_actions", label: "Sweeper Actions", source: "position" },
    { key: "pass_accuracy_pct", label: "Distribution Acc.", source: "position", suffix: "%", decimals: 1 },
    { key: "long_ball_accuracy_pct", label: "Long-Ball Acc.", source: "position", suffix: "%", decimals: 1 },
  ],
  CB: [
    { key: "tackles", label: "Tackles", source: "position" },
    { key: "tackles_won", label: "Tackles Won", source: "position" },
    { key: "interceptions", label: "Interceptions", source: "position" },
    { key: "clearances", label: "Clearances", source: "position" },
    { key: "blocks", label: "Blocks", source: "position" },
    { key: "aerial_duels_won", label: "Aerials Won", source: "position" },
    { key: "pass_accuracy_pct", label: "Pass Accuracy", source: "position", suffix: "%", decimals: 1 },
    { key: "progressive_passes", label: "Progressive Passes", source: "position" },
    { key: "progressive_carries", label: "Progressive Carries", source: "position" },
    { key: "errors", label: "Errors", source: "position" },
  ],
  FB: [
    { key: "tackles", label: "Tackles", source: "position" },
    { key: "interceptions", label: "Interceptions", source: "position" },
    { key: "ball_recoveries", label: "Ball Recoveries", source: "position" },
    { key: "progressive_passes", label: "Progressive Passes", source: "position" },
    { key: "progressive_carries", label: "Progressive Carries", source: "position" },
    { key: "crosses_completed", label: "Successful Crosses", source: "position" },
    { key: "key_passes", label: "Key Passes", source: "totals" },
    { key: "total_xa", label: "Expected Assists (xA)", source: "totals", decimals: 2 },
    { key: "assists", label: "Assists", source: "totals" },
  ],
  CDM: [
    { key: "tackles", label: "Tackles", source: "position" },
    { key: "interceptions", label: "Interceptions", source: "position" },
    { key: "ball_recoveries", label: "Ball Recoveries", source: "position" },
    { key: "pressures", label: "Pressures", source: "position" },
    { key: "pass_accuracy_pct", label: "Pass Accuracy", source: "position", suffix: "%", decimals: 1 },
    { key: "progressive_passes", label: "Progressive Passes", source: "position" },
    { key: "progressive_carries", label: "Progressive Carries", source: "position" },
    { key: "passes_into_final_third", label: "Final-3rd Passes", source: "position" },
    { key: "key_passes", label: "Key Passes", source: "totals" },
  ],
  CM: [
    { key: "pass_accuracy_pct", label: "Pass Accuracy", source: "position", suffix: "%", decimals: 1 },
    { key: "progressive_passes", label: "Progressive Passes", source: "position" },
    { key: "progressive_carries", label: "Progressive Carries", source: "position" },
    { key: "passes_into_final_third", label: "Final-3rd Passes", source: "position" },
    { key: "key_passes", label: "Key Passes", source: "totals" },
    { key: "total_xa", label: "Total xA", source: "totals", decimals: 2 },
    { key: "ball_recoveries", label: "Recoveries", source: "position" },
    { key: "tackles", label: "Tackles", source: "position" },
    { key: "interceptions", label: "Interceptions", source: "position" },
  ],
  CAM: [
    { key: "goals", label: "Goals", source: "totals" },
    { key: "assists", label: "Assists", source: "totals" },
    { key: "total_xg", label: "Total xG", source: "totals", decimals: 2 },
    { key: "total_xa", label: "Total xA", source: "totals", decimals: 2 },
    { key: "key_passes", label: "Key Passes", source: "totals" },
    { key: "progressive_passes", label: "Progressive Passes", source: "position" },
    { key: "progressive_carries", label: "Progressive Carries", source: "position" },
    { key: "passes_into_box", label: "Box Passes", source: "position" },
    { key: "through_balls", label: "Through Balls", source: "position" },
    { key: "dribbles_completed", label: "Successful Dribbles", source: "position" },
  ],
  W: [
    { key: "goals", label: "Goals", source: "totals" },
    { key: "assists", label: "Assists", source: "totals" },
    { key: "total_xg", label: "Total xG", source: "totals", decimals: 2 },
    { key: "total_xa", label: "Total xA", source: "totals", decimals: 2 },
    { key: "dribbles_completed", label: "Dribbles Won", source: "position" },
    { key: "take_on_success_pct", label: "Take-On %", source: "position", suffix: "%", decimals: 1 },
    { key: "progressive_carries", label: "Progressive Carries", source: "position" },
    { key: "crosses_completed", label: "Successful Crosses", source: "position" },
    { key: "touches_in_box", label: "Box Touches", source: "position" },
  ],
  ST: [
    { key: "goals", label: "Goals", source: "totals" },
    { key: "total_xg", label: "Total xG", source: "totals", decimals: 2 },
    { key: "goals_minus_xg", label: "Goals − xG", source: "totals", decimals: 2 },
    { key: "xg_per_shot", label: "xG / Shot", source: "totals", decimals: 3 },
    { key: "goals_per_90", label: "Goals / 90", source: "totals", decimals: 2 },
    { key: "shots", label: "Total Shots", source: "totals" },
    { key: "shots_on_target", label: "Shots on Target", source: "position" },
    { key: "touches_in_box", label: "Box Touches", source: "position" },
    { key: "pressures", label: "Pressures", source: "position" },
  ],
};

function formatVal(val: number | null | undefined, decimals = 0, suffix = ""): string {
  if (val === null || val === undefined) return "N/A";
  const formatted = decimals > 0 ? val.toFixed(decimals) : String(Math.round(val));
  return `${formatted}${suffix}`;
}

export function PositionMetricsGrid({
  dashboard,
}: {
  dashboard: PlayerSeasonDashboardResponse;
}) {
  const pos: CanonicalPosition = dashboard.position_evaluated ?? "ST";
  const defs = POSITION_METRIC_SETS[pos] ?? POSITION_METRIC_SETS.ST;

  return (
    <div className="rounded-2xl border border-slate-800/90 bg-slate-900/50 p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-200">
            Position-Specific Profile — {dashboard.position_label ?? pos}
          </h3>
          <p className="text-xs text-slate-400">
            Metrics dynamically tailored to the evaluated role. Missing metrics are marked N/A (never coerced to 0).
          </p>
        </div>
        <span className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 font-mono-num text-[11px] text-slate-300">
          Source: {dashboard.provenance.source}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {defs.map((d) => {
          const raw =
            d.source === "totals"
              ? (dashboard.season_totals as unknown as Record<string, number | null>)[d.key]
              : dashboard.position_metrics[d.key];
          const isPositiveDelta = d.key === "goals_minus_xg" && typeof raw === "number" && raw > 0;
          const isNegativeDelta = d.key === "goals_minus_xg" && typeof raw === "number" && raw < 0;
          return (
            <div
              key={d.key}
              className="rounded-xl border border-slate-800/80 bg-slate-950/70 p-3.5 transition-colors hover:border-slate-700"
            >
              <div className="text-[11px] font-medium text-slate-400">{d.label}</div>
              <div
                className={`mt-1.5 font-mono-num text-xl font-bold ${
                  raw === null || raw === undefined
                    ? "text-slate-600"
                    : isPositiveDelta
                      ? "text-emerald-400"
                      : isNegativeDelta
                        ? "text-rose-400"
                        : "text-slate-100"
                }`}
              >
                {isPositiveDelta ? "+" : ""}
                {formatVal(raw, d.decimals ?? 0, d.suffix ?? "")}
              </div>
            </div>
          );
        })}
      </div>

      {dashboard.unavailable_metrics.length > 0 && (
        <div className="mt-4 rounded-xl border border-amber-500/20 bg-amber-500/5 px-3.5 py-2.5 text-xs text-amber-200/90">
          <span className="font-semibold">Data transparency:</span>{" "}
          Not supplied by <code className="text-amber-300">{dashboard.provenance.source}</code> for{" "}
          {pos}: {dashboard.unavailable_metrics.join(", ")}.
        </div>
      )}
    </div>
  );
}
