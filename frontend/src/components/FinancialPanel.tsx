import { RefreshCw } from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { FinancialResponse } from "../types/api";

function fmtEur(val: number | null | undefined): string {
  if (val === null || val === undefined) return "N/A";
  if (val === 0) return "€0 (Free)";
  if (Math.abs(val) >= 1_000_000) return `€${(val / 1_000_000).toFixed(2)}M`;
  if (Math.abs(val) >= 1_000) return `€${(val / 1_000).toFixed(0)}k`;
  return `€${val.toFixed(0)}`;
}

interface FinancialPanelProps {
  data: FinancialResponse | null;
  syncing: boolean;
  onSyncTransfermarkt: (force?: boolean) => void;
}

export function FinancialPanel({
  data,
  syncing,
  onSyncTransfermarkt,
}: FinancialPanelProps) {
  if (!data) {
    return (
      <div className="py-16 text-center font-mono-num text-xs text-zinc-500">
        LOADING FINANCIAL LEDGER...
      </div>
    );
  }

  const mvChart = data.market_value_history.map((m) => ({
    date: m.date.slice(0, 7),
    valueM: Number((m.value_eur / 1_000_000).toFixed(2)),
    club: m.club,
  }));

  return (
    <div className="space-y-6">
      {/* Header & Live Sync Control */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] px-5 py-4">
        <div>
          <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
            Transfer Fee & Financial Value Engine · Transfermarkt
          </div>
          <div className="mt-1 text-sm font-semibold text-zinc-100">
            {data.has_financial_data
              ? `${data.transfers.length} transfer records · ${data.market_value_history.length} historical valuation points`
              : "No Transfermarkt records cached for this player yet"}
          </div>
        </div>
        <button
          onClick={() => onSyncTransfermarkt(data.has_financial_data)}
          disabled={syncing}
          className="inline-flex items-center gap-2 rounded-md bg-[var(--theme-accent)] px-3.5 py-2 text-xs font-semibold text-[var(--theme-accent-ink)] transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
          {syncing
            ? "Syncing Transfermarkt..."
            : data.has_financial_data
              ? "Refresh Transfermarkt"
              : "Sync Transfermarkt Now"}
        </button>
      </div>

      {/* 3-Axis Financial Conclusion (Sporting / Financial / Transfer Value) */}
      <div className="grid grid-cols-1 divide-y divide-white/[0.08] rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] md:grid-cols-3 md:divide-x md:divide-y-0">
        <div className="p-5">
          <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
            1. Sporting Performance
          </div>
          <div className="mt-2 text-sm font-medium text-zinc-100">
            {data.evaluations.sporting_performance}
          </div>
        </div>
        <div className="p-5">
          <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
            2. Financial Performance
          </div>
          <div className="mt-2 text-sm font-medium text-zinc-100">
            {data.evaluations.financial_performance}
          </div>
        </div>
        <div className="p-5">
          <div className="font-mono-num text-[10px] uppercase tracking-widest text-zinc-500">
            3. Transfer Value Verdict
          </div>
          <div className="mt-2 text-sm font-semibold text-[var(--theme-accent)]">
            {data.evaluations.transfer_value}
          </div>
        </div>
      </div>

      {data.has_financial_data && data.summary && (
        <>
          {/* Key Financial Figures Strip */}
          <div className="grid grid-cols-2 divide-x divide-white/[0.08] rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] py-4 sm:grid-cols-4">
            <div className="px-5">
              <div className="text-[11px] text-zinc-500">Reference Transfer Fee</div>
              <div className="font-display font-mono-num mt-1 text-2xl font-bold text-zinc-50">
                {fmtEur(data.summary.reference_transfer?.fee_eur)}
              </div>
              {data.summary.reference_transfer && (
                <div className="mt-1 font-mono-num text-[10px] uppercase text-zinc-500">
                  {data.summary.reference_transfer.fee_reliability} ·{" "}
                  {data.summary.reference_transfer.to_club}
                </div>
              )}
            </div>
            <div className="px-5">
              <div className="text-[11px] text-zinc-500">Current Est. Market Value</div>
              <div className="font-display font-mono-num mt-1 text-2xl font-bold text-[var(--theme-accent)]">
                {fmtEur(data.summary.current_market_value_eur)}
              </div>
              <div className="mt-1 font-mono-num text-[10px] text-zinc-500">
                Peak: {fmtEur(data.summary.peak_market_value_eur)}
              </div>
            </div>
            <div className="px-5">
              <div className="text-[11px] text-zinc-500">Cost / Synced 90 Mins</div>
              <div className="font-display font-mono-num mt-1 text-2xl font-bold text-zinc-100">
                {fmtEur(data.summary.cost_per_90_eur)}
              </div>
              <div className="mt-1 font-mono-num text-[10px] text-zinc-500">
                {fmtEur(data.summary.cost_per_appearance_eur)} / app
              </div>
            </div>
            <div className="px-5">
              <div className="text-[11px] text-zinc-500">
                {data.summary.cost_per_goal_contribution_eur !== null
                  ? "Cost / Goal Contribution"
                  : "Value vs Fee Delta"}
              </div>
              <div className="font-display font-mono-num mt-1 text-2xl font-bold text-zinc-100">
                {data.summary.cost_per_goal_contribution_eur !== null
                  ? fmtEur(data.summary.cost_per_goal_contribution_eur)
                  : data.summary.market_value_change_vs_fee_eur !== null
                    ? `${data.summary.market_value_change_vs_fee_eur >= 0 ? "+" : ""}${fmtEur(data.summary.market_value_change_vs_fee_eur)}`
                    : "N/A"}
              </div>
              <div className="mt-1 font-mono-num text-[10px] text-zinc-500">
                {data.summary.synced_appearances} apps · {data.summary.synced_minutes}&apos;
              </div>
            </div>
          </div>

          {/* Historical Market Value Curve */}
          {mvChart.length > 0 && (
            <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] p-5">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                    Historical Market Value Trajectory (€ Millions)
                  </h3>
                  <p className="mt-0.5 text-[11px] text-zinc-500">
                    Transfermarkt editorial estimates across observation dates
                  </p>
                </div>
                <span className="font-mono-num text-[10px] text-zinc-500">
                  Latest: {data.summary.current_market_value_date ?? "—"}
                </span>
              </div>
              <div className="h-60 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={mvChart} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                    <defs>
                      <linearGradient id="mvFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--theme-accent)" stopOpacity={0.28} />
                        <stop offset="95%" stopColor="var(--theme-accent)" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                    <XAxis
                      dataKey="date"
                      tick={{ fill: "#71717a", fontSize: 10 }}
                      axisLine={{ stroke: "rgba(255,255,255,0.08)" }}
                      tickLine={false}
                    />
                    <YAxis
                      tick={{ fill: "#71717a", fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `€${v}M`}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#09090b",
                        borderColor: "rgba(255,255,255,0.14)",
                        borderRadius: "8px",
                        fontSize: "11px",
                      }}
                      formatter={(val: unknown) => [`€${val}M`, "Est. Market Value"]}
                    />
                    <Area
                      type="monotone"
                      dataKey="valueM"
                      stroke="var(--theme-accent)"
                      strokeWidth={2}
                      fill="url(#mvFill)"
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          )}

          {/* Transfer History Ledger */}
          {data.transfers.length > 0 && (
            <div className="overflow-hidden rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]">
              <div className="border-b border-white/[0.07] px-4 py-3 text-xs font-semibold uppercase tracking-wider text-zinc-200">
                Transfer History Ledger
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-white/[0.07] bg-[var(--theme-surface-2)] font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
                    <tr>
                      <th className="px-4 py-2.5">Date</th>
                      <th className="px-4 py-2.5">Move</th>
                      <th className="px-3 py-2.5">Type</th>
                      <th className="px-3 py-2.5">Fee Reliability</th>
                      <th className="px-4 py-2.5 text-right">Fee</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.05]">
                    {data.transfers.map((t) => (
                      <tr key={t.id} className="hover:bg-white/[0.02]">
                        <td className="font-mono-num px-4 py-2.5 text-zinc-500">
                          {t.transfer_date ?? "—"}
                        </td>
                        <td className="px-4 py-2.5 font-medium text-zinc-100">
                          {t.from_club ?? "—"} <span className="text-zinc-600">→</span>{" "}
                          {t.to_club ?? "—"}
                        </td>
                        <td className="font-mono-num px-3 py-2.5 text-[11px] text-zinc-400">
                          {t.fee_type ?? "—"}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className="rounded border border-white/10 bg-white/[0.03] px-1.5 py-0.5 font-mono-num text-[10px] uppercase text-zinc-300">
                            {t.fee_reliability}
                          </span>
                        </td>
                        <td className="font-mono-num px-4 py-2.5 text-right font-semibold text-zinc-100">
                          {fmtEur(t.fee_eur)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {/* Methodology & Disclaimers */}
      <div className="rounded-lg border border-white/[0.07] bg-[var(--theme-surface-2)] p-4 text-[11px] text-zinc-400">
        <ul className="space-y-1">
          {data.notes.map((n, i) => (
            <li key={i}>• {n}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}
