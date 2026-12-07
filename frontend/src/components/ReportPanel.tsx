import { useState } from "react";
import { Check, Copy, Download, RefreshCw } from "lucide-react";
import type { PlayerReportResponse } from "../types/api";

interface ReportPanelProps {
  report: PlayerReportResponse | null;
  loading: boolean;
  onRegenerate: () => void;
}

export function ReportPanel({ report, loading, onRegenerate }: ReportPanelProps) {
  const [copied, setCopied] = useState(false);

  const handleCopy = () => {
    if (!report) return;
    navigator.clipboard.writeText(report.markdown).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };

  const handleDownload = () => {
    if (!report) return;
    const blob = new Blob([report.markdown], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${report.header.player.toLowerCase().replace(/\s+/g, "_")}_${report.header.season.replace("/", "-")}_report.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading && !report) {
    return (
      <div className="py-16 text-center font-mono-num text-xs text-zinc-500">
        COMPILING 7-SECTION EVIDENCE REPORT...
      </div>
    );
  }

  if (!report) return null;

  const { header: h, sections: s } = report;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Report Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] px-5 py-3.5">
        <div>
          <div className="font-mono-num text-[10px] uppercase tracking-widest text-[var(--theme-accent)]">
            Structured Player Performance Report · {report.generator}
          </div>
          <div className="mt-0.5 font-mono-num text-[11px] text-zinc-500">
            Generated {report.generated_at.replace("T", " ").slice(0, 19)} UTC · Deterministic stats separated from interpretation
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.08]"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-[var(--theme-accent)]" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? "Copied" : "Copy Markdown"}
          </button>
          <button
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 rounded-md border border-white/15 bg-white/[0.04] px-3 py-1.5 text-xs font-medium text-zinc-200 hover:bg-white/[0.08]"
          >
            <Download className="h-3.5 w-3.5" />
            Export .md
          </button>
          <button
            onClick={onRegenerate}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md bg-[var(--theme-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--theme-accent-ink)] hover:opacity-90 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Editorial Document Surface */}
      <article className="divide-y divide-white/[0.08] rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]">
        {/* Dossier Metadata Header */}
        <div className="p-6">
          <div className="font-mono-num text-[10px] uppercase tracking-[0.2em] text-zinc-500">
            PLAYER PERFORMANCE DOSSIER
          </div>
          <h2 className="font-display mt-1 text-3xl font-bold text-zinc-50">{h.player}</h2>
          <div className="mt-4 grid grid-cols-2 gap-x-6 gap-y-2.5 border-t border-white/[0.07] pt-4 text-xs sm:grid-cols-3">
            {[
              ["Position", `${h.position} (${h.position_label})`],
              ["Club", h.club],
              ["Competition", `${h.league} · ${h.season}`],
              ["Transfer Fee", h.transfer_fee],
              ["Market Value", h.market_value],
              ["Data Source", h.source],
            ].map(([k, v]) => (
              <div key={k}>
                <div className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
                  {k}
                </div>
                <div className="mt-0.5 font-medium text-zinc-200">{v}</div>
              </div>
            ))}
          </div>

          {report.ai_executive_summary && (
            <div className="mt-5 rounded-md border border-[var(--theme-accent-border)] bg-[var(--theme-accent-soft)] p-4 text-xs leading-relaxed text-zinc-200">
              <div className="mb-1.5 font-mono-num text-[10px] font-semibold uppercase tracking-widest text-[var(--theme-accent)]">
                AI Executive Synthesis ({report.generator})
              </div>
              <p className="whitespace-pre-line">{report.ai_executive_summary}</p>
            </div>
          )}
        </div>

        {/* Section 1 */}
        <section className="p-6">
          <h3 className="font-mono-num text-[11px] font-semibold uppercase tracking-widest text-zinc-400">
            Section 1 · Overall Performance
          </h3>
          <div className="mt-3 space-y-2.5 text-sm leading-relaxed">
            <p className="text-zinc-200">
              <span className="font-mono-num text-[11px] uppercase text-zinc-500">Observation: </span>
              {s.overall_performance.observations}
            </p>
            <p className="text-zinc-400">
              <span className="font-mono-num text-[11px] uppercase text-[var(--theme-accent)]">Interpretation: </span>
              {s.overall_performance.interpretation}
            </p>
          </div>
        </section>

        {/* Sections 2 & 3 */}
        <section className="grid grid-cols-1 divide-y divide-white/[0.08] md:grid-cols-2 md:divide-x md:divide-y-0">
          <div className="p-6">
            <h3 className="font-mono-num text-[11px] font-semibold uppercase tracking-widest text-[var(--theme-accent)]">
              Section 2 · Strengths
            </h3>
            <ul className="mt-3 space-y-2 text-xs leading-relaxed text-zinc-300">
              {s.strengths.map((item, idx) => (
                <li key={idx} className="flex gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--theme-accent)]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          <div className="p-6">
            <h3 className="font-mono-num text-[11px] font-semibold uppercase tracking-widest text-[#fb7185]">
              Section 3 · Weaknesses & Watch Areas
            </h3>
            <ul className="mt-3 space-y-2 text-xs leading-relaxed text-zinc-300">
              {s.weaknesses.map((item, idx) => (
                <li key={idx} className="flex gap-2">
                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#fb7185]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Section 4 */}
        <section className="p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-mono-num text-[11px] font-semibold uppercase tracking-widest text-zinc-400">
              Section 4 · Performance vs Expectations
            </h3>
            <span className="font-mono-num text-xs font-semibold text-[var(--theme-accent)]">
              {s.performance_vs_expectations.classification} (
              {s.performance_vs_expectations.composite_percentile ?? "—"}/100)
            </span>
          </div>
          <ul className="mt-3 space-y-1.5 text-xs leading-relaxed text-zinc-300">
            {s.performance_vs_expectations.evidence.map((ev, idx) => (
              <li key={idx}>• {ev}</li>
            ))}
          </ul>
        </section>

        {/* Section 5 */}
        <section className="p-6">
          <h3 className="font-mono-num text-[11px] font-semibold uppercase tracking-widest text-zinc-400">
            Section 5 · Financial Evaluation
          </h3>
          <p className="mt-3 text-xs leading-relaxed text-zinc-300">
            {s.financial_evaluation.observations}
          </p>
          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded border border-white/[0.07] bg-[var(--theme-surface-2)] p-3 text-xs">
              <div className="font-mono-num text-[10px] uppercase text-zinc-500">Sporting</div>
              <div className="mt-1 text-zinc-200">{s.financial_evaluation.verdicts.sporting_performance}</div>
            </div>
            <div className="rounded border border-white/[0.07] bg-[var(--theme-surface-2)] p-3 text-xs">
              <div className="font-mono-num text-[10px] uppercase text-zinc-500">Financial</div>
              <div className="mt-1 text-zinc-200">{s.financial_evaluation.verdicts.financial_performance}</div>
            </div>
            <div className="rounded border border-white/[0.07] bg-[var(--theme-surface-2)] p-3 text-xs">
              <div className="font-mono-num text-[10px] uppercase text-zinc-500">Transfer Value</div>
              <div className="mt-1 font-semibold text-[var(--theme-accent)]">
                {s.financial_evaluation.verdicts.transfer_value}
              </div>
            </div>
          </div>
        </section>

        {/* Section 6 */}
        <section className="p-6">
          <h3 className="font-mono-num text-[11px] font-semibold uppercase tracking-widest text-zinc-400">
            Section 6 · Current Form & Career Peak
          </h3>
          <div className="mt-3 space-y-2 text-xs leading-relaxed text-zinc-300">
            <p>{s.form_and_peak.form_observations}</p>
            <p className="text-zinc-400">{s.form_and_peak.peak_observations}</p>
          </div>
        </section>

        {/* Section 7: All 9 Analytical Conclusion Questions */}
        <section className="p-6">
          <h3 className="font-mono-num text-[11px] font-semibold uppercase tracking-widest text-zinc-400">
            Section 7 · Final Analytical Conclusion (Observations vs Interpretations)
          </h3>
          <div className="mt-4 divide-y divide-white/[0.06]">
            {s.final_conclusion.map((item) => (
              <div key={item.q} className="py-3.5 first:pt-0 last:pb-0">
                <div className="text-xs font-semibold text-zinc-100">{item.q}</div>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
                  <span className="font-mono-num text-[10px] uppercase text-zinc-500">
                    Observation:{" "}
                  </span>
                  {item.observation}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-zinc-400">
                  <span className="font-mono-num text-[10px] uppercase text-[var(--theme-accent)]">
                    Interpretation:{" "}
                  </span>
                  {item.interpretation}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Limitations Footer */}
        <section className="bg-[var(--theme-surface-2)] p-5 text-[11px] text-zinc-500">
          <div className="font-mono-num mb-1.5 text-[10px] uppercase tracking-wider text-zinc-400">
            Assumptions & Data Limitations
          </div>
          <ul className="space-y-1">
            {report.data_limitations.filter(Boolean).map((lim, i) => (
              <li key={i}>• {lim}</li>
            ))}
          </ul>
        </section>
      </article>
    </div>
  );
}
