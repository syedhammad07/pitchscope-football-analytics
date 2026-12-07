from dataclasses import dataclass
from typing import Any

import numpy as np
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.entities import Competition, Player, PlayerSeasonSummary, Season
from app.providers.base import CANONICAL_POSITIONS
from app.validation.validator import compute_per90, compute_xg_per_shot


@dataclass(frozen=True)
class PositionMetricSpec:
    key: str
    label: str
    source: str  # "summary" | "extra" | "derived"
    mode: str  # "per90" | "rate"
    higher_is_better: bool = True
    weight: float = 1.0
    unit: str = "per_90"


# Curated 6-8 evaluation axes for EVERY canonical football position
POSITION_EVALUATION_SPECS: dict[str, list[PositionMetricSpec]] = {
    "GK": [
        PositionMetricSpec("gk_save_pct", "Save %", "extra", "rate", True, 1.5, "%"),
        PositionMetricSpec("gk_saves", "Saves / 90", "extra", "per90", True, 1.1, "per_90"),
        PositionMetricSpec("gk_goals_conceded", "Goals Conceded / 90", "extra", "per90", False, 1.4, "per_90"),
        PositionMetricSpec("clean_sheet", "Clean Sheets / 90", "extra", "per90", True, 1.1, "per_90"),
        PositionMetricSpec("pass_accuracy_pct", "Distribution Acc %", "extra", "rate", True, 0.9, "%"),
        PositionMetricSpec("long_ball_accuracy_pct", "Long-Ball Acc %", "extra", "rate", True, 0.8, "%"),
        PositionMetricSpec("gk_sweeper_actions", "Sweeper Actions / 90", "extra", "per90", True, 0.7, "per_90"),
    ],
    "CB": [
        PositionMetricSpec("tackles_won", "Tackles Won / 90", "extra", "per90", True, 1.3, "per_90"),
        PositionMetricSpec("interceptions", "Interceptions / 90", "extra", "per90", True, 1.3, "per_90"),
        PositionMetricSpec("clearances", "Clearances / 90", "extra", "per90", True, 1.0, "per_90"),
        PositionMetricSpec("blocks", "Blocks / 90", "extra", "per90", True, 1.0, "per_90"),
        PositionMetricSpec("aerial_duels_won", "Aerials Won / 90", "extra", "per90", True, 1.1, "per_90"),
        PositionMetricSpec("pass_accuracy_pct", "Pass Accuracy %", "extra", "rate", True, 1.1, "%"),
        PositionMetricSpec("progressive_passes", "Progressive Passes / 90", "extra", "per90", True, 1.2, "per_90"),
        PositionMetricSpec("progressive_carries", "Progressive Carries / 90", "extra", "per90", True, 0.9, "per_90"),
    ],
    "FB": [
        PositionMetricSpec("tackles_won", "Tackles Won / 90", "extra", "per90", True, 1.1, "per_90"),
        PositionMetricSpec("interceptions", "Interceptions / 90", "extra", "per90", True, 1.0, "per_90"),
        PositionMetricSpec("ball_recoveries", "Recoveries / 90", "extra", "per90", True, 1.0, "per_90"),
        PositionMetricSpec("progressive_passes", "Progressive Passes / 90", "extra", "per90", True, 1.2, "per_90"),
        PositionMetricSpec("progressive_carries", "Progressive Carries / 90", "extra", "per90", True, 1.2, "per_90"),
        PositionMetricSpec("crosses_completed", "Successful Crosses / 90", "extra", "per90", True, 1.0, "per_90"),
        PositionMetricSpec("key_passes", "Key Passes / 90", "summary", "per90", True, 1.1, "per_90"),
        PositionMetricSpec("xa", "xA / 90", "summary", "per90", True, 1.2, "per_90"),
    ],
    "CDM": [
        PositionMetricSpec("tackles_won", "Tackles Won / 90", "extra", "per90", True, 1.3, "per_90"),
        PositionMetricSpec("interceptions", "Interceptions / 90", "extra", "per90", True, 1.3, "per_90"),
        PositionMetricSpec("ball_recoveries", "Recoveries / 90", "extra", "per90", True, 1.2, "per_90"),
        PositionMetricSpec("pressures", "Pressures / 90", "extra", "per90", True, 1.0, "per_90"),
        PositionMetricSpec("pass_accuracy_pct", "Pass Accuracy %", "extra", "rate", True, 1.2, "%"),
        PositionMetricSpec("progressive_passes", "Progressive Passes / 90", "extra", "per90", True, 1.3, "per_90"),
        PositionMetricSpec("passes_into_final_third", "Final-3rd Passes / 90", "extra", "per90", True, 1.1, "per_90"),
        PositionMetricSpec("progressive_carries", "Progressive Carries / 90", "extra", "per90", True, 0.9, "per_90"),
    ],
    "CM": [
        PositionMetricSpec("pass_accuracy_pct", "Pass Accuracy %", "extra", "rate", True, 1.0, "%"),
        PositionMetricSpec("progressive_passes", "Progressive Passes / 90", "extra", "per90", True, 1.4, "per_90"),
        PositionMetricSpec("progressive_carries", "Progressive Carries / 90", "extra", "per90", True, 1.2, "per_90"),
        PositionMetricSpec("passes_into_final_third", "Final-3rd Passes / 90", "extra", "per90", True, 1.1, "per_90"),
        PositionMetricSpec("key_passes", "Key Passes / 90", "summary", "per90", True, 1.2, "per_90"),
        PositionMetricSpec("xa", "xA / 90", "summary", "per90", True, 1.2, "per_90"),
        PositionMetricSpec("ball_recoveries", "Recoveries / 90", "extra", "per90", True, 1.0, "per_90"),
        PositionMetricSpec("tackles_won", "Tackles Won / 90", "extra", "per90", True, 1.0, "per_90"),
    ],
    "CAM": [
        PositionMetricSpec("goals", "Goals / 90", "summary", "per90", True, 1.2, "per_90"),
        PositionMetricSpec("xg", "xG / 90", "summary", "per90", True, 1.2, "per_90"),
        PositionMetricSpec("xa", "xA / 90", "summary", "per90", True, 1.4, "per_90"),
        PositionMetricSpec("key_passes", "Key Passes / 90", "summary", "per90", True, 1.3, "per_90"),
        PositionMetricSpec("progressive_passes", "Progressive Passes / 90", "extra", "per90", True, 1.2, "per_90"),
        PositionMetricSpec("progressive_carries", "Progressive Carries / 90", "extra", "per90", True, 1.2, "per_90"),
        PositionMetricSpec("passes_into_box", "Box Passes / 90", "extra", "per90", True, 1.1, "per_90"),
        PositionMetricSpec("dribbles_completed", "Dribbles Won / 90", "extra", "per90", True, 1.0, "per_90"),
    ],
    "W": [
        PositionMetricSpec("goals", "Goals / 90", "summary", "per90", True, 1.3, "per_90"),
        PositionMetricSpec("xg", "xG / 90", "summary", "per90", True, 1.3, "per_90"),
        PositionMetricSpec("xa", "xA / 90", "summary", "per90", True, 1.3, "per_90"),
        PositionMetricSpec("shots", "Shots / 90", "summary", "per90", True, 1.0, "per_90"),
        PositionMetricSpec("dribbles_completed", "Dribbles Won / 90", "extra", "per90", True, 1.2, "per_90"),
        PositionMetricSpec("take_on_success_pct", "Take-On %", "extra", "rate", True, 0.9, "%"),
        PositionMetricSpec("progressive_carries", "Progressive Carries / 90", "extra", "per90", True, 1.2, "per_90"),
        PositionMetricSpec("touches_in_box", "Box Touches / 90", "extra", "per90", True, 1.1, "per_90"),
    ],
    "ST": [
        PositionMetricSpec("goals", "Goals / 90", "summary", "per90", True, 1.5, "per_90"),
        PositionMetricSpec("xg", "xG / 90", "summary", "per90", True, 1.5, "per_90"),
        PositionMetricSpec("xg_per_shot", "xG / Shot", "derived", "rate", True, 1.1, "xG/shot"),
        PositionMetricSpec("shots", "Shots / 90", "summary", "per90", True, 1.1, "per_90"),
        PositionMetricSpec("xa", "xA / 90", "summary", "per90", True, 0.9, "per_90"),
        PositionMetricSpec("touches_in_box", "Box Touches / 90", "extra", "per90", True, 1.2, "per_90"),
        PositionMetricSpec("aerial_duels_won", "Aerials Won / 90", "extra", "per90", True, 0.8, "per_90"),
        PositionMetricSpec("pressures", "Pressures / 90", "extra", "per90", True, 0.8, "per_90"),
    ],
}


def extract_metric_value(pss: PlayerSeasonSummary, spec: PositionMetricSpec) -> float | None:
    minutes = pss.minutes
    if spec.source == "derived":
        if spec.key == "xg_per_shot":
            return compute_xg_per_shot(pss.xg, pss.shots)
        return None
    if spec.source == "summary":
        raw = getattr(pss, spec.key, None)
    else:
        raw = (pss.extra_metrics or {}).get(spec.key)
    if raw is None:
        return None
    val = float(raw)
    if spec.mode == "per90":
        return compute_per90(val, minutes)
    return round(val, 4)


def percentile_rank(value: float, cohort: list[float], *, higher_is_better: bool = True) -> float:
    """Empirical percentile rank in [0, 100] with mid-rank handling for ties."""
    if not cohort:
        return 50.0
    arr = np.asarray(cohort, dtype=np.float64)
    if higher_is_better:
        below = float(np.sum(arr < value))
        equal = float(np.sum(np.isclose(arr, value, atol=1e-9)))
    else:
        below = float(np.sum(arr > value))
        equal = float(np.sum(np.isclose(arr, value, atol=1e-9)))
    pct = 100.0 * (below + 0.5 * equal) / len(arr)
    return round(max(0.0, min(100.0, pct)), 1)


def sample_confidence(minutes: int | None) -> dict[str, Any]:
    mins = minutes or 0
    if mins >= 900:
        return {
            "tier": "High",
            "minutes": mins,
            "note": f"Full-sample basis ({mins} mins; >= 10 full 90s).",
        }
    if mins >= 450:
        return {
            "tier": "Moderate",
            "minutes": mins,
            "note": f"Moderate sample ({mins} mins; 5–10 full 90s). Treat extreme deltas with caution.",
        }
    return {
        "tier": "Limited",
        "minutes": mins,
        "note": f"Small sample ({mins} mins; < 5 full 90s). Per-90 rates and finishing variance carry high noise.",
    }


def evaluate_player_expectations(
    db: Session,
    *,
    player_id: int,
    season_year: int,
    position_override: str | None = None,
    source: str | None = None,
    competition_code: str | None = None,
) -> dict[str, Any]:
    """
    Deterministic Phase 5 Performance vs Expectations Engine.
    Never fabricates metrics; explicitly documents peer cohort size, minutes threshold,
    sustainability flags, strengths, and weaknesses.
    """
    player = db.get(Player, player_id)
    if player is None:
        raise ValueError(f"Player {player_id} not found.")

    stmt = (
        select(PlayerSeasonSummary, Season, Competition)
        .join(Season, PlayerSeasonSummary.season_id == Season.id)
        .join(Competition, Season.competition_id == Competition.id)
        .where(PlayerSeasonSummary.player_id == player_id, Season.start_year == season_year)
    )
    if source:
        stmt = stmt.where(PlayerSeasonSummary.source == source)
    if competition_code:
        stmt = stmt.where(Competition.code == competition_code)

    rows = db.execute(stmt).all()
    if not rows:
        raise ValueError(f"No season data found for player {player_id} in season {season_year}.")

    # Pick highest-minutes record if multiple competitions exist in the same start year
    rows.sort(key=lambda r: (r[0].minutes or 0), reverse=True)
    pss, season, comp = rows[0]

    evaluated_pos = (
        position_override.upper()
        if position_override and position_override.upper() in CANONICAL_POSITIONS
        else (pss.canonical_position or player.primary_position or "ST")
    )
    specs = POSITION_EVALUATION_SPECS.get(evaluated_pos, POSITION_EVALUATION_SPECS["ST"])

    # Determine adaptive minimum-minutes peer threshold (short tournament vs full league)
    max_season_mins = max(
        (
            r[0] or 0
            for r in db.execute(
                select(PlayerSeasonSummary.minutes).where(
                    PlayerSeasonSummary.season_id == season.id,
                    PlayerSeasonSummary.source == pss.source,
                )
            ).all()
        ),
        default=0,
    )
    min_peer_minutes = 450 if max_season_mins >= 1500 else 180

    # Primary cohort: same position in the same competition-season with >= min_peer_minutes
    peer_rows = db.execute(
        select(PlayerSeasonSummary).where(
            PlayerSeasonSummary.season_id == season.id,
            PlayerSeasonSummary.source == pss.source,
            PlayerSeasonSummary.canonical_position == evaluated_pos,
            PlayerSeasonSummary.minutes >= min_peer_minutes,
        )
    ).scalars().all()

    cohort_scope = f"{comp.name} {season.label} ({evaluated_pos}, >= {min_peer_minutes}')"

    # Fallback if tournament/league cohort for this position is very small (< 8 peers):
    # widen to all same-position peers from the SAME data source (never mixing providers!)
    if len(peer_rows) < 8:
        peer_rows = db.execute(
            select(PlayerSeasonSummary).where(
                PlayerSeasonSummary.source == pss.source,
                PlayerSeasonSummary.canonical_position == evaluated_pos,
                PlayerSeasonSummary.minutes >= min_peer_minutes,
            )
        ).scalars().all()
        cohort_scope = f"All synced {pss.source} {evaluated_pos} peers (>= {min_peer_minutes}')"

    # Also check player's other seasons/competitions from the SAME source for historical baseline
    other_rows = db.execute(
        select(PlayerSeasonSummary, Season, Competition)
        .join(Season, PlayerSeasonSummary.season_id == Season.id)
        .join(Competition, Season.competition_id == Competition.id)
        .where(
            PlayerSeasonSummary.player_id == player_id,
            PlayerSeasonSummary.source == pss.source,
            PlayerSeasonSummary.id != pss.id,
            PlayerSeasonSummary.minutes >= 180,
        )
    ).all()

    metric_breakdown: list[dict[str, Any]] = []
    weighted_pcts: list[tuple[float, float]] = []

    for spec in specs:
        player_val = extract_metric_value(pss, spec)
        cohort_vals = [
            v for v in (extract_metric_value(peer, spec) for peer in peer_rows) if v is not None
        ]
        if player_val is None or not cohort_vals:
            continue

        pct = percentile_rank(player_val, cohort_vals, higher_is_better=spec.higher_is_better)
        peer_median = round(float(np.median(cohort_vals)), 3)
        peer_p75 = round(float(np.percentile(cohort_vals, 75)), 3)
        peer_p25 = round(float(np.percentile(cohort_vals, 25)), 3)

        # Prior baseline across player's other seasons if available
        prior_vals = [
            v for v in (extract_metric_value(r[0], spec) for r in other_rows) if v is not None
        ]
        prior_avg = round(float(np.mean(prior_vals)), 3) if prior_vals else None

        weighted_pcts.append((pct, spec.weight))
        metric_breakdown.append(
            {
                "key": spec.key,
                "label": spec.label,
                "unit": spec.unit,
                "value": round(player_val, 3),
                "peer_median": peer_median,
                "peer_p25": peer_p25,
                "peer_p75": peer_p75,
                "percentile": pct,
                "higher_is_better": spec.higher_is_better,
                "weight": spec.weight,
                "player_other_seasons_avg": prior_avg,
                "vs_median_delta": round(
                    (player_val - peer_median) if spec.higher_is_better else (peer_median - player_val),
                    3,
                ),
            }
        )

    composite_score = (
        round(
            sum(p * w for p, w in weighted_pcts) / sum(w for _, w in weighted_pcts),
            1,
        )
        if weighted_pcts
        else None
    )

    # Expected vs Actual output checks (position-aware)
    expected_checks: list[dict[str, Any]] = []
    sustainability_flags: list[str] = []

    goals_minus_xg = (
        round(pss.goals - pss.xg, 3) if pss.goals is not None and pss.xg is not None else None
    )
    assists_minus_xa = (
        round(pss.assists - pss.xa, 3) if pss.assists is not None and pss.xa is not None else None
    )

    if evaluated_pos in {"ST", "W", "CAM", "CM"} and goals_minus_xg is not None:
        expected_checks.append(
            {
                "metric": "Goals vs Expected Goals (xG)",
                "actual": pss.goals,
                "expected": round(pss.xg or 0.0, 2),
                "delta": goals_minus_xg,
                "interpretation": (
                    "Converting above chance quality"
                    if goals_minus_xg >= 1.5
                    else "Converting below chance quality"
                    if goals_minus_xg <= -1.5
                    else "Broadly aligned with chance quality"
                ),
            }
        )
        if goals_minus_xg >= 2.5:
            sustainability_flags.append(
                f"Finishing exceeds xG by +{goals_minus_xg:.2f} goals ({pss.goals} goals from {pss.xg:.2f} xG). "
                "Above-expected finishing may reflect elite ball-striking or short-term variance; verify across multiple seasons before assuming permanence."
            )
        elif goals_minus_xg <= -2.5:
            sustainability_flags.append(
                f"Goals trail xG by {goals_minus_xg:.2f} ({pss.goals} goals from {pss.xg:.2f} xG). "
                "Underlying shot quality remains stronger than raw goal output."
            )

    if evaluated_pos in {"CAM", "CM", "W", "FB", "ST"} and assists_minus_xa is not None:
        expected_checks.append(
            {
                "metric": "Assists vs Expected Assists (xA)",
                "actual": pss.assists,
                "expected": round(pss.xa or 0.0, 2),
                "delta": assists_minus_xa,
                "interpretation": (
                    "Teammates converting chances above expectation"
                    if assists_minus_xa >= 1.5
                    else "Teammates finishing below created chance quality"
                    if assists_minus_xa <= -1.5
                    else "Assists aligned with chance-creation quality"
                ),
            }
        )

    if evaluated_pos == "GK":
        gk_xg_faced = (pss.extra_metrics or {}).get("gk_xg_faced_all_shots")
        gk_conceded = (pss.extra_metrics or {}).get("gk_goals_conceded")
        if isinstance(gk_xg_faced, (int, float)) and isinstance(gk_conceded, (int, float)):
            diff = round(float(gk_xg_faced) - float(gk_conceded), 2)
            expected_checks.append(
                {
                    "metric": "Team Pre-Shot xG Faced vs Goals Conceded",
                    "actual": int(gk_conceded),
                    "expected": round(float(gk_xg_faced), 2),
                    "delta": diff,
                    "interpretation": (
                        "Conceded fewer goals than opponent pre-shot xG"
                        if diff >= 1.5
                        else "Conceded more goals than opponent pre-shot xG"
                        if diff <= -1.5
                        else "Conceded broadly in line with pre-shot xG faced"
                    ),
                }
            )
            sustainability_flags.append(
                "Note: StatsBomb Open Data supplies pre-shot xG faced rather than Post-Shot xG (PSxG), "
                "so team defending and opponent finishing quality both influence this differential."
            )

    # Classification
    conf = sample_confidence(pss.minutes)
    if composite_score is None:
        classification = "INSUFFICIENT DATA"
        rationale = "Not enough positional metrics or peers to establish an expectation baseline."
    elif composite_score >= 65.0:
        classification = "OVERPERFORMING"
        rationale = (
            f"Weighted positional composite of {composite_score:.1f}/100 exceeds the {evaluated_pos} "
            f"peer expectation band (40–65) across {len(peer_rows)} comparable players."
        )
    elif composite_score >= 40.0:
        classification = "PERFORMING AS EXPECTED"
        rationale = (
            f"Weighted positional composite of {composite_score:.1f}/100 sits within the expected "
            f"{evaluated_pos} benchmark band (40–65) across {len(peer_rows)} comparable players."
        )
    else:
        classification = "UNDERPERFORMING"
        rationale = (
            f"Weighted positional composite of {composite_score:.1f}/100 falls below the {evaluated_pos} "
            f"peer expectation baseline (40–65) across {len(peer_rows)} comparable players."
        )

    if not sustainability_flags:
        sustainability_flags.append(
            "Underlying expected metrics and positional volume show no extreme short-term outlier distortion."
        )

    # Strengths (>= 72nd percentile) and Weaknesses (<= 35th percentile)
    sorted_by_pct = sorted(metric_breakdown, key=lambda x: x["percentile"], reverse=True)
    strengths = [
        {
            "metric": m["label"],
            "percentile": m["percentile"],
            "value": m["value"],
            "peer_median": m["peer_median"],
            "unit": m["unit"],
            "evidence": (
                f"{m['label']}: {m['value']} vs {evaluated_pos} median {m['peer_median']} "
                f"({m['percentile']:.0f}th percentile)."
            ),
        }
        for m in sorted_by_pct
        if m["percentile"] >= 72.0
    ][:5]

    weaknesses = [
        {
            "metric": m["label"],
            "percentile": m["percentile"],
            "value": m["value"],
            "peer_median": m["peer_median"],
            "unit": m["unit"],
            "evidence": (
                f"{m['label']}: {m['value']} vs {evaluated_pos} median {m['peer_median']} "
                f"({m['percentile']:.0f}th percentile)."
            ),
        }
        for m in reversed(sorted_by_pct)
        if m["percentile"] <= 35.0
    ][:4]

    return {
        "player_id": player.id,
        "player_name": player.full_name,
        "position_evaluated": evaluated_pos,
        "position_label": CANONICAL_POSITIONS.get(evaluated_pos, evaluated_pos),
        "competition_code": comp.code,
        "competition_name": comp.name,
        "season_year": season.start_year,
        "season_label": season.label,
        "source": pss.source,
        "classification": classification,
        "composite_percentile": composite_score,
        "rationale": rationale,
        "sample_confidence": conf,
        "cohort": {
            "scope": cohort_scope,
            "peer_count": len(peer_rows),
            "min_minutes": min_peer_minutes,
        },
        "expected_vs_actual": expected_checks,
        "sustainability": sustainability_flags,
        "metric_percentiles": metric_breakdown,
        "strengths": strengths,
        "weaknesses": weaknesses,
    }
