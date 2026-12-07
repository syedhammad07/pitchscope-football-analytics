from datetime import datetime, timezone
import hashlib
import json
import os
from typing import Any

import httpx
from sqlalchemy.orm import Session

from app.analytics.expectations import evaluate_player_expectations
from app.analytics.financial import evaluate_financial_performance
from app.analytics.form_peak import compute_form_and_peak
from app.models.entities import Competition, Player, PlayerReport, PlayerSeasonSummary, Season
from app.providers.base import CANONICAL_POSITIONS
from sqlalchemy import select


def _fmt_eur(val: float | None) -> str:
    if val is None:
        return "Unavailable"
    if val == 0:
        return "€0 (Free)"
    if val >= 1_000_000:
        return f"€{val / 1_000_000:.2f}M"
    if val >= 1_000:
        return f"€{val / 1_000:.0f}k"
    return f"€{val:.0f}"


def _build_deterministic_report(bundle: dict[str, Any]) -> dict[str, Any]:
    """
    Zero-hallucination deterministic evidence synthesizer implementing all 7 sections
    and all 9 Section 18 conclusion questions strictly from validated bundle statistics.
    """
    hdr = bundle["header"]
    totals = bundle["season_totals"]
    exp = bundle["expectations"]
    fin = bundle["financial"]
    fp = bundle["form_and_peak"]

    name = hdr["player"]
    pos = hdr["position"]
    pos_label = hdr["position_label"]
    comp = hdr["league"]
    season_label = hdr["season"]
    mins = totals.get("minutes") or 0
    apps = totals.get("matches") or 0
    comp_pct = exp.get("composite_percentile")
    exp_class = exp.get("classification")
    conf = exp.get("sample_confidence", {})

    # Section 1: Overall Performance
    highlights: list[str] = [
        f"Recorded {apps} appearances ({mins} minutes) in {comp} ({season_label}) as {pos_label}.",
    ]
    if pos == "GK":
        pm = bundle.get("position_metrics", {})
        highlights.append(
            f"Shot-stopping: {pm.get('gk_saves', 'N/A')} saves ({pm.get('gk_save_pct', 'N/A')}% save rate), "
            f"{pm.get('clean_sheet', 'N/A')} clean sheets, {pm.get('gk_goals_conceded', 'N/A')} goals conceded."
        )
    else:
        highlights.append(
            f"Attacking output: {totals.get('goals', 0)} goals ({totals.get('xg', 0)} xG), "
            f"{totals.get('assists', 0)} assists ({totals.get('xa', 0)} xA), {totals.get('shots', 0)} shots."
        )
    if comp_pct is not None:
        highlights.append(
            f"Positional peer composite: {comp_pct:.1f}/100 across {exp['cohort']['peer_count']} {pos} peers ({exp['cohort']['scope']})."
        )

    def _an(word: str) -> str:
        return f"an {word}" if (word or "")[:1].lower() in "aeiou" else f"a {word}"

    sec1_obs = " ".join(highlights)
    sec1_interp = (
        f"On a per-90 positional basis, {name} delivered {_an(exp_class.lower())} campaign for {_an(pos_label)} "
        f"(sample confidence: {conf.get('tier', 'Unknown')})."
        if comp_pct is not None
        else f"Available records establish {name}'s raw output, though peer-benchmark coverage is insufficient for a composite rating."
    )

    # Section 2: Strengths
    strengths = exp.get("strengths", [])
    strengths_items = (
        [s["evidence"] for s in strengths]
        if strengths
        else [f"No evaluated {pos} metrics reached the 72nd positional percentile threshold in this sample."]
    )

    # Section 3: Weaknesses
    weaknesses = exp.get("weaknesses", [])
    weaknesses_items = (
        [w["evidence"] for w in weaknesses]
        if weaknesses
        else [f"No evaluated {pos} metrics fell below the 35th positional percentile in this cohort; profile is balanced across measured axes."]
    )

    # Section 4: Performance vs Expectations
    exp_checks = exp.get("expected_vs_actual", [])
    exp_evidence = [
        f"{c['metric']}: actual {c['actual']} vs expected {c['expected']} (delta {c['delta']:+.2f}) — {c['interpretation']}."
        for c in exp_checks
    ]
    exp_evidence.extend(exp.get("sustainability", []))

    # Section 5: Financial Evaluation
    fin_eval = fin["evaluations"]
    if fin["has_financial_data"] and fin["summary"]:
        fs = fin["summary"]
        ref_t = fs.get("reference_transfer")
        fee_desc = (
            f"{_fmt_eur(ref_t['fee_eur'])} ({ref_t['fee_reliability']}, {ref_t['from_club']} → {ref_t['to_club']} on {ref_t['date']})"
            if ref_t
            else "No paid transfer recorded"
        )
        fin_obs = (
            f"Reference transfer: {fee_desc}. Current estimated market value: {_fmt_eur(fs['current_market_value_eur'])} "
            f"(observed {fs['current_market_value_date'] or 'N/A'}; peak {_fmt_eur(fs['peak_market_value_eur'])}). "
            f"Synced efficiency: {_fmt_eur(fs['cost_per_appearance_eur'])}/app, {_fmt_eur(fs['cost_per_90_eur'])}/90."
        )
    else:
        fin_obs = (
            "No transfer fee or Transfermarkt valuation history is currently synced for this player. "
            "Sync Transfermarkt data in the Financial Value view to evaluate investment return."
        )

    # Section 6: Form and Peak
    form = fp["form"]
    peak = fp["career_peak"]
    recent = form["recent"]
    best_s = peak.get("best_season")
    form_obs = (
        f"Last {form['actual_window']} matches ({recent['minutes']} mins): classification '{form['classification']}' "
        f"(positional index {recent['index_avg']} vs season avg {form['season_average']['index_avg']}, "
        f"delta {form['vs_season_pct']:+.1f}%)."
        if recent["index_avg"] is not None and form["vs_season_pct"] is not None
        else f"Recent match sample ({form['actual_window']} matches) is insufficient to compute a form delta."
    )
    peak_obs = (
        f"Strongest archived stint: {best_s['season_label']} {best_s['competition_name']} "
        f"({best_s['matches']} apps, {best_s['minutes']} mins). Trajectory: {peak['trajectory']['stage']}. "
        f"{peak['coverage_note']}"
        if best_s
        else peak["coverage_note"]
    )

    # Section 7: Answering all 9 Required Questions (Section 18)
    top_strength_str = strengths[0]["metric"] if strengths else "balanced baseline consistency"
    top_weakness_str = weaknesses[0]["metric"] if weaknesses else "no major sub-35th percentile deficit identified"
    questions = [
        {
            "q": "1. How well did the player perform?",
            "observation": sec1_obs,
            "interpretation": sec1_interp,
        },
        {
            "q": "2. Did they meet expectations?",
            "observation": exp["rationale"],
            "interpretation": (
                f"Classified as {exp_class}. {exp['sustainability'][0]}"
                if exp.get("sustainability")
                else f"Classified as {exp_class}."
            ),
        },
        {
            "q": "3. Did they justify their transfer fee?",
            "observation": fin_obs,
            "interpretation": (
                f"Sporting: {fin_eval['sporting_performance']}. "
                f"Financial: {fin_eval['financial_performance']}. "
                f"Transfer Value Verdict: {fin_eval['transfer_value']}."
            ),
        },
        {
            "q": "4. Are they currently in good form?",
            "observation": form_obs,
            "interpretation": (
                f"Form reads as '{form['classification']}' over the latest {form['actual_window']}-match sample; "
                "interpret carefully alongside minutes played and opponent context."
            ),
        },
        {
            "q": "5. Are they performing at their peak?",
            "observation": peak_obs,
            "interpretation": peak["trajectory"]["explanation"],
        },
        {
            "q": "6. What are their biggest strengths?",
            "observation": " ".join(strengths_items[:3]),
            "interpretation": f"Primary statistical edge centers on {top_strength_str}.",
        },
        {
            "q": "7. What are their biggest weaknesses?",
            "observation": " ".join(weaknesses_items[:3]),
            "interpretation": f"Primary watch area is {top_weakness_str}.",
        },
        {
            "q": "8. What should they improve?",
            "observation": (
                f"Lowest-percentile evaluated metrics: {', '.join(w['metric'] for w in weaknesses[:2])}."
                if weaknesses
                else "All evaluated positional axes sit above the 35th percentile."
            ),
            "interpretation": (
                f"Targeted tactical gains in {weaknesses[0]['metric']} would elevate overall positional balance."
                if weaknesses
                else "Focus on sustaining per-90 efficiency across higher competition volume and verifying multi-season repeatability."
            ),
        },
        {
            "q": "9. How do they compare with positional peers?",
            "observation": (
                f"Ranked at the {comp_pct:.1f}th composite percentile among {exp['cohort']['peer_count']} "
                f"{pos_label} peers ({exp['cohort']['scope']})."
                if comp_pct is not None
                else "Insufficient peer cohort data for positional percentile ranking."
            ),
            "interpretation": (
                "Outperforms the majority of comparable positional peers on per-90 normalized output."
                if (comp_pct or 0) >= 65
                else "Tracks close to the positional cohort median."
                if (comp_pct or 0) >= 40
                else "Trails the positional cohort median on per-90 normalized output."
            ),
        },
    ]

    return {
        "header": hdr,
        "sections": {
            "overall_performance": {
                "observations": sec1_obs,
                "interpretation": sec1_interp,
                "highlights": highlights,
            },
            "strengths": strengths_items,
            "weaknesses": weaknesses_items,
            "performance_vs_expectations": {
                "classification": exp_class,
                "composite_percentile": comp_pct,
                "sample_confidence": conf,
                "evidence": exp_evidence,
            },
            "financial_evaluation": {
                "observations": fin_obs,
                "verdicts": fin_eval,
                "notes": fin["notes"],
            },
            "form_and_peak": {
                "form_observations": form_obs,
                "peak_observations": peak_obs,
                "trajectory": peak["trajectory"],
            },
            "final_conclusion": questions,
        },
        "data_limitations": [
            f"Primary statistical source: {hdr['source']}.",
            conf.get("note", ""),
            peak["coverage_note"],
            *(fin["notes"][:2] if fin["has_financial_data"] else ["Transfermarkt financial data not yet synced."]),
        ],
    }


def report_to_markdown(report: dict[str, Any]) -> str:
    h = report["header"]
    s = report["sections"]
    lines = [
        "# PLAYER PERFORMANCE REPORT",
        "",
        f"- **PLAYER:** {h['player']}",
        f"- **POSITION:** {h['position']} ({h['position_label']})",
        f"- **CLUB:** {h['club']}",
        f"- **LEAGUE / COMPETITION:** {h['league']}",
        f"- **SEASON:** {h['season']}",
        f"- **TRANSFER FEE:** {h['transfer_fee']}",
        f"- **MARKET VALUE:** {h['market_value']}",
        f"- **DATA SOURCE:** {h['source']}",
        "",
        "## SECTION 1: OVERALL PERFORMANCE",
        f"**Observations:** {s['overall_performance']['observations']}",
        "",
        f"**Interpretation:** {s['overall_performance']['interpretation']}",
        "",
        "## SECTION 2: STRENGTHS",
        *[f"- {item}" for item in s["strengths"]],
        "",
        "## SECTION 3: WEAKNESSES",
        *[f"- {item}" for item in s["weaknesses"]],
        "",
        "## SECTION 4: PERFORMANCE VS EXPECTATIONS",
        f"- **Classification:** {s['performance_vs_expectations']['classification']} "
        f"(Composite: {s['performance_vs_expectations']['composite_percentile']}/100)",
        *[f"- {ev}" for ev in s["performance_vs_expectations"]["evidence"]],
        "",
        "## SECTION 5: FINANCIAL EVALUATION",
        s["financial_evaluation"]["observations"],
        f"- **Sporting Performance:** {s['financial_evaluation']['verdicts']['sporting_performance']}",
        f"- **Financial Performance:** {s['financial_evaluation']['verdicts']['financial_performance']}",
        f"- **Transfer Value:** {s['financial_evaluation']['verdicts']['transfer_value']}",
        "",
        "## SECTION 6: FORM AND PEAK",
        f"- **Current Form:** {s['form_and_peak']['form_observations']}",
        f"- **Career Peak & Trajectory:** {s['form_and_peak']['peak_observations']}",
        "",
        "## SECTION 7: FINAL CONCLUSION",
    ]
    for item in s["final_conclusion"]:
        lines.extend(
            [
                f"### {item['q']}",
                f"- *Statistical Observation:* {item['observation']}",
                f"- *Analytical Interpretation:* {item['interpretation']}",
                "",
            ]
        )
    lines.append("## DATA LIMITATIONS & PROVENANCE")
    lines.extend(f"- {note}" for note in report.get("data_limitations", []) if note)
    return "\n".join(lines)


async def _optional_llm_narrative(bundle: dict[str, Any]) -> tuple[str | None, str]:
    """
    Optional LLM commentary layer (only runs when GEMINI_API_KEY or OPENAI_API_KEY is configured).
    Strictly constrained to interpret ONLY facts present in `bundle` without inventing any numbers.
    """
    gemini_key = os.getenv("GEMINI_API_KEY")
    if gemini_key:
        prompt = (
            "You are a senior football data scientist writing a concise 2-paragraph executive scouting brief. "
            "RULES: 1) NEVER invent any statistic not present in the JSON below. "
            "2) Explicitly cite exact metrics supporting every claim. "
            "3) Clearly distinguish statistical observations from analytical interpretations. "
            "4) Mention sample-size or missing-data limitations honestly.\n\n"
            f"VERIFIED FACT BUNDLE JSON:\n{json.dumps(bundle, default=str)[:9000]}"
        )
        try:
            async with httpx.AsyncClient(timeout=20.0) as client:
                r = await client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={gemini_key}",
                    json={"contents": [{"parts": [{"text": prompt}]}]},
                )
            if r.status_code == 200:
                candidates = r.json().get("candidates") or []
                if candidates:
                    text = candidates[0]["content"]["parts"][0]["text"]
                    return text.strip(), "llm:gemini-2.5-flash"
        except Exception:
            pass
    return None, "deterministic"


async def generate_player_report(
    db: Session,
    *,
    player_id: int,
    season_year: int,
    position_override: str | None = None,
    use_llm: bool = True,
) -> dict[str, Any]:
    player = db.get(Player, player_id)
    if player is None:
        raise ValueError(f"Player {player_id} not found.")

    rows = db.execute(
        select(PlayerSeasonSummary, Season, Competition)
        .join(Season, PlayerSeasonSummary.season_id == Season.id)
        .join(Competition, Season.competition_id == Competition.id)
        .where(PlayerSeasonSummary.player_id == player_id, Season.start_year == season_year)
    ).all()
    if not rows:
        raise ValueError(f"No season records found for player {player_id} in {season_year}.")
    rows.sort(key=lambda r: (r[0].minutes or 0), reverse=True)
    pss, season, comp = rows[0]

    evaluated_pos = (
        position_override.upper()
        if position_override and position_override.upper() in CANONICAL_POSITIONS
        else (pss.canonical_position or player.primary_position or "ST")
    )

    expectations = evaluate_player_expectations(
        db,
        player_id=player_id,
        season_year=season_year,
        position_override=evaluated_pos,
        source=pss.source,
        competition_code=comp.code,
    )
    financial = evaluate_financial_performance(
        db,
        player_id=player_id,
        season_year=season_year,
        position_override=evaluated_pos,
    )
    form_peak = compute_form_and_peak(
        db,
        player_id=player_id,
        season_year=season_year,
        window=5,
        position_override=evaluated_pos,
    )

    ref_transfer = (financial.get("summary") or {}).get("reference_transfer")
    fee_display = (
        f"{_fmt_eur(ref_transfer['fee_eur'])} ({ref_transfer['fee_reliability']})"
        if ref_transfer
        else "Unavailable (sync Transfermarkt)"
    )
    mv_display = (
        f"{_fmt_eur(financial['summary']['current_market_value_eur'])} "
        f"(est. {financial['summary']['current_market_value_date']})"
        if financial.get("summary") and financial["summary"].get("current_market_value_eur") is not None
        else "Unavailable (sync Transfermarkt)"
    )

    fact_bundle = {
        "header": {
            "player": player.full_name,
            "position": evaluated_pos,
            "position_label": CANONICAL_POSITIONS.get(evaluated_pos, evaluated_pos),
            "club": pss.team_name or "Unknown",
            "league": comp.name,
            "season": season.label,
            "transfer_fee": fee_display,
            "market_value": mv_display,
            "source": pss.source,
        },
        "season_totals": {
            "matches": pss.matches,
            "minutes": pss.minutes,
            "goals": pss.goals,
            "assists": pss.assists,
            "shots": pss.shots,
            "xg": round(pss.xg, 2) if pss.xg is not None else None,
            "xa": round(pss.xa, 2) if pss.xa is not None else None,
        },
        "position_metrics": pss.extra_metrics or {},
        "expectations": expectations,
        "financial": financial,
        "form_and_peak": form_peak,
    }

    report = _build_deterministic_report(fact_bundle)
    narrative, generator = (await _optional_llm_narrative(fact_bundle)) if use_llm else (None, "deterministic")
    report["ai_executive_summary"] = narrative
    report["generator"] = generator
    report["generated_at"] = datetime.now(timezone.utc).isoformat()
    report["markdown"] = report_to_markdown(report)

    bundle_hash = hashlib.sha256(
        json.dumps(fact_bundle, sort_keys=True, default=str).encode("utf-8")
    ).hexdigest()

    db.add(
        PlayerReport(
            player_id=player.id,
            season_id=season.id,
            position_evaluated=evaluated_pos,
            fact_bundle_hash=bundle_hash,
            generator=generator,
            report_json=report,
        )
    )
    db.commit()
    return report
