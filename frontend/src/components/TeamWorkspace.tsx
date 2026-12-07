import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { api } from "../api/client";
import type { TeamAnalysisResponse, TeamListItem } from "../types/api";
import { ordinal } from "../utils/format";

interface TeamWorkspaceProps {
  onOpenPlayer: (playerId: number, compCode?: string | null) => void;
  competitionFilter?: string;
  onActiveCompetitionChange?: (compCode: string, compName: string) => void;
}

export function TeamWorkspace({
  onOpenPlayer,
  competitionFilter = "",
  onActiveCompetitionChange,
}: TeamWorkspaceProps) {
  const [teams, setTeams] = useState<TeamListItem[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<number | null>(null);
  const [analysis, setAnalysis] = useState<TeamAnalysisResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const visibleTeams = competitionFilter
    ? teams.filter((t) => t.competition_code === competitionFilter)
    : teams;

  useEffect(() => {
    api
      .listTeams()
      .then((list) => {
        setTeams(list);
        if (list.length > 0 && selectedTeamId === null) {
          setSelectedTeamId(list[0].team_id);
        }
      })
      .catch(() => {});
  }, []);

  // When competition bar changes, jump cleanly to the top team in that league/tournament
  useEffect(() => {
    if (!visibleTeams.length) return;
    if (!visibleTeams.some((t) => t.team_id === selectedTeamId)) {
      setSelectedTeamId(visibleTeams[0].team_id);
    }
  }, [competitionFilter, teams]);

  useEffect(() => {
    if (selectedTeamId === null) return;
    setLoading(true);
    api
      .getTeamAnalysis(selectedTeamId)
      .then((res) => {
        setAnalysis(res);
        onActiveCompetitionChange?.(res.competition_code, res.competition_name);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [selectedTeamId]);

  const statusTone = (status: string) => {
    if (status === "Strong") return "theme-accent-pill";
    if (status === "Performance Gap") return "text-[#fb7185] border-[#fb7185]/30 bg-[#fb7185]/10";
    if (status === "Thin Depth") return "text-amber-300 border-amber-400/30 bg-amber-400/10";
    return "text-zinc-300 border-white/15 bg-white/[0.04]";
  };

  return (
    <div className="space-y-6">
      {/* Team Selector Masthead */}
      <section className="flex flex-col justify-between gap-4 border-b border-[var(--theme-border)] pb-5 lg:flex-row lg:items-end">
        <div>
          <div className="font-mono-num text-[10px] uppercase tracking-[0.2em] text-[var(--theme-accent)]">
            Expansion · Squad Telemetry, Positional Depth & Recruitment Gaps
          </div>
          <h1 className="font-display mt-1 text-3xl font-bold text-zinc-50">
            {analysis ? analysis.team_name : "Team Analysis"}
          </h1>
          {analysis && (
            <p className="mt-1 text-xs text-zinc-400">
              {analysis.competition_name} · {analysis.season_label} ·{" "}
              {analysis.record.matches_synced} matches synced · {analysis.squad_roster.length} players used
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedTeamId ?? ""}
            onChange={(e) => setSelectedTeamId(Number(e.target.value))}
            aria-label="Select team"
            className="rounded-md border border-white/15 bg-[var(--theme-surface)] px-3 py-2 text-xs font-medium text-zinc-100 outline-none focus:border-white/35"
          >
            {visibleTeams.map((t) => (
              <option key={`${t.team_id}-${t.competition_code}-${t.season_year}`} value={t.team_id}>
                {t.team_name} — {t.competition_name} {t.season_label} ({t.squad_size} players)
              </option>
            ))}
          </select>
        </div>
      </section>

      {loading && !analysis && (
        <div className="py-16 text-center font-mono-num text-xs text-zinc-500">
          ANALYZING SQUAD DEPTH & RECRUITMENT GAPS...
        </div>
      )}

      {analysis && (
        <>
          {/* Squad Efficiency Headline Strip */}
          <div className="grid grid-cols-2 divide-x divide-white/[0.08] rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] py-4 sm:grid-cols-5">
            <div className="px-4">
              <div className="text-[11px] text-zinc-500">Synced Record</div>
              <div className="font-display font-mono-num mt-0.5 text-2xl font-bold text-[var(--theme-accent)]">
                {analysis.record.wins}W-{analysis.record.draws}D-{analysis.record.losses}L
              </div>
              <div className="font-mono-num text-[10px] text-zinc-500">
                GF {analysis.record.goals_for} · GA {analysis.record.goals_against} (
                {analysis.record.goal_difference >= 0 ? "+" : ""}
                {analysis.record.goal_difference})
              </div>
            </div>
            <div className="px-4">
              <div className="text-[11px] text-zinc-500">Squad xG / Finishing</div>
              <div className="font-display font-mono-num mt-0.5 text-2xl font-bold text-zinc-100">
                {analysis.attacking_efficiency.total_xg.toFixed(1)}
              </div>
              <div className="font-mono-num text-[10px] text-zinc-400">
                G − xG:{" "}
                <span
                  className={
                    analysis.attacking_efficiency.goals_minus_xg >= 0
                      ? "text-[var(--theme-accent)]"
                      : "text-[#fb7185]"
                  }
                >
                  {analysis.attacking_efficiency.goals_minus_xg >= 0 ? "+" : ""}
                  {analysis.attacking_efficiency.goals_minus_xg.toFixed(2)}
                </span>
              </div>
            </div>
            <div className="px-4">
              <div className="text-[11px] text-zinc-500">Pass Accuracy</div>
              <div className="font-display font-mono-num mt-0.5 text-2xl font-bold text-zinc-100">
                {analysis.progression_and_defense.pass_accuracy_pct !== null
                  ? `${analysis.progression_and_defense.pass_accuracy_pct}%`
                  : "—"}
              </div>
              <div className="font-mono-num text-[10px] text-zinc-500">
                {analysis.attacking_efficiency.total_shots} shots ·{" "}
                {analysis.attacking_efficiency.xg_per_shot?.toFixed(3) ?? "—"} xG/sh
              </div>
            </div>
            <div className="px-4">
              <div className="text-[11px] text-zinc-500">Progression Volume</div>
              <div className="font-display font-mono-num mt-0.5 text-2xl font-bold text-zinc-100">
                {analysis.progression_and_defense.progressive_passes}
              </div>
              <div className="font-mono-num text-[10px] text-zinc-500">
                Prog P · {analysis.progression_and_defense.progressive_carries} Prog C
              </div>
            </div>
            <div className="px-4">
              <div className="text-[11px] text-zinc-500">Defensive Actions</div>
              <div className="font-display font-mono-num mt-0.5 text-2xl font-bold text-zinc-100">
                {analysis.progression_and_defense.tackles_won +
                  analysis.progression_and_defense.interceptions}
              </div>
              <div className="font-mono-num text-[10px] text-zinc-500">
                {analysis.progression_and_defense.tackles_won} TklW ·{" "}
                {analysis.progression_and_defense.interceptions} Int
              </div>
            </div>
          </div>

          {/* 8-Position Squad Depth Matrix & Automated Recruitment Gaps */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
            <div className="overflow-hidden rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] xl:col-span-7">
              <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3 text-xs">
                <span className="font-semibold uppercase tracking-wider text-zinc-200">
                  8-Position Squad Depth & Quality Matrix
                </span>
                <span className="font-mono-num text-[10px] text-zinc-500">
                  WEIGHTED PEER PERCENTILE
                </span>
              </div>
              <div className="divide-y divide-white/[0.06]">
                {analysis.positional_depth.map((row) => (
                  <div
                    key={row.position}
                    className="grid grid-cols-12 items-center gap-2 px-4 py-3 text-xs hover:bg-white/[0.02]"
                  >
                    <div className="col-span-3">
                      <span className="font-mono-num font-semibold text-zinc-100">{row.position}</span>
                      <div className="truncate text-[10px] text-zinc-500">{row.position_label}</div>
                    </div>
                    <div className="col-span-2 font-mono-num text-[11px] text-zinc-400">
                      {row.players_used} used · {row.regulars_180_plus} reg
                    </div>
                    <div className="col-span-3">
                      {row.lead_player && row.lead_player_id ? (
                        <button
                          onClick={() => onOpenPlayer(row.lead_player_id!)}
                          className="truncate text-left font-medium text-zinc-200 hover:text-[var(--theme-accent)]"
                        >
                          {row.lead_player}
                        </button>
                      ) : (
                        <span className="text-zinc-600">—</span>
                      )}
                    </div>
                    <div className="col-span-1 text-right font-mono-num font-semibold text-zinc-100">
                      {row.weighted_percentile !== null ? row.weighted_percentile.toFixed(0) : "—"}
                    </div>
                    <div className="col-span-3 text-right">
                      <span
                        className={`inline-block rounded border px-2 py-0.5 font-mono-num text-[10px] font-medium ${statusTone(row.status)}`}
                      >
                        {row.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Automated Recruitment Gaps + Recommended External Replacements */}
            <div className="rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)] xl:col-span-5">
              <div className="border-b border-white/[0.07] px-4 py-3 text-xs font-semibold uppercase tracking-wider text-zinc-200">
                Detected Recruitment Gaps & External Targets
              </div>
              <div className="divide-y divide-white/[0.06]">
                {analysis.recruitment_gaps.length === 0 ? (
                  <div className="p-5 text-xs text-zinc-400">
                    No high-priority positional or depth gaps flagged in this synced squad.
                  </div>
                ) : (
                  analysis.recruitment_gaps.map((gap) => (
                    <div key={gap.position} className="p-4">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-zinc-100">
                          {gap.position} · {gap.position_label}
                        </span>
                        <span
                          className={`rounded border px-2 py-0.5 font-mono-num text-[10px] ${
                            gap.severity === "High"
                              ? "border-[#fb7185]/35 bg-[#fb7185]/10 text-[#fb7185]"
                              : "border-amber-400/35 bg-amber-400/10 text-amber-300"
                          }`}
                        >
                          {gap.severity} Priority
                        </span>
                      </div>
                      <p className="mt-1 text-[11px] text-zinc-400">{gap.reason}</p>

                      {gap.suggested_targets.length > 0 && (
                        <div className="mt-3 space-y-1.5">
                          <div className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
                            Statistically Matched Targets
                          </div>
                          {gap.suggested_targets.map((t) => (
                            <button
                              key={t.player_id}
                              onClick={() => onOpenPlayer(t.player_id)}
                              className="flex w-full items-center justify-between rounded border border-white/[0.07] bg-[var(--theme-canvas)] px-3 py-2 text-left text-xs transition-colors hover:border-[var(--theme-accent-border)]"
                            >
                              <div>
                                <div className="font-medium text-zinc-100">{t.player_name}</div>
                                <div className="text-[10px] text-zinc-500">
                                  {t.team_name} · {t.archetype}
                                </div>
                              </div>
                              <div className="flex items-center gap-2 font-mono-num">
                                <span className="font-semibold text-[var(--theme-accent)]">
                                  {t.suitability_score.toFixed(0)}
                                </span>
                                <ArrowUpRight className="h-3 w-3 text-zinc-500" />
                              </div>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Full Squad Roster Telemetry Ledger */}
          <div className="overflow-hidden rounded-lg border border-[var(--theme-border)] bg-[var(--theme-surface)]">
            <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3 text-xs">
              <span className="font-semibold uppercase tracking-wider text-zinc-200">
                Full Squad Roster Ledger
              </span>
              <span className="font-mono-num text-[10px] text-zinc-500">
                {analysis.market_value_coverage.note}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-white/[0.07] bg-[var(--theme-surface-2)] font-mono-num text-[10px] uppercase tracking-wider text-zinc-500">
                  <tr>
                    <th className="px-4 py-2.5">Player</th>
                    <th className="px-3 py-2.5">Role</th>
                    <th className="px-3 py-2.5">ML Archetype</th>
                    <th className="px-3 py-2.5 text-right">Apps</th>
                    <th className="px-3 py-2.5 text-right">Mins</th>
                    <th className="px-3 py-2.5 text-right">G / A</th>
                    <th className="px-3 py-2.5 text-right">xG / xA</th>
                    <th className="px-4 py-2.5 text-right">Peer Pct</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {analysis.squad_roster.map((p) => (
                    <tr
                      key={p.player_id}
                      onClick={() => onOpenPlayer(p.player_id)}
                      className="cursor-pointer hover:bg-white/[0.03]"
                    >
                      <td className="px-4 py-2.5 font-medium text-zinc-100">{p.player_name}</td>
                      <td className="font-mono-num px-3 py-2.5 text-[11px] text-zinc-400">
                        {p.position}
                      </td>
                      <td className="px-3 py-2.5 text-[11px] text-zinc-400">
                        {p.archetype ?? "—"}
                      </td>
                      <td className="font-mono-num px-3 py-2.5 text-right text-zinc-400">
                        {p.matches ?? 0}
                      </td>
                      <td className="font-mono-num px-3 py-2.5 text-right text-zinc-300">
                        {p.minutes}&apos;
                      </td>
                      <td className="font-mono-num px-3 py-2.5 text-right text-zinc-200">
                        {p.goals} / {p.assists}
                      </td>
                      <td className="font-mono-num px-3 py-2.5 text-right text-zinc-400">
                        {p.xg.toFixed(1)} / {p.xa.toFixed(1)}
                      </td>
                      <td className="font-mono-num px-4 py-2.5 text-right font-semibold text-[var(--theme-accent)]">
                        {p.composite_percentile !== null ? ordinal(p.composite_percentile) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
