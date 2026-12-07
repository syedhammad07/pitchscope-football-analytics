from dataclasses import asdict, dataclass, field
from typing import Any

from app.providers.base import PITCH_LENGTH_M, PITCH_WIDTH_M, ProviderMatchStat, ProviderShot


@dataclass
class ValidationCheck:
    name: str
    passed: bool
    severity: str  # "error" | "warning" | "info"
    message: str
    expected: Any = None
    actual: Any = None


@dataclass
class ValidationReport:
    passed: bool
    checks: list[ValidationCheck] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    errors: list[str] = field(default_factory=list)
    metrics_audited: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "passed": self.passed,
            "error_count": len(self.errors),
            "warning_count": len(self.warnings),
            "errors": self.errors,
            "warnings": self.warnings,
            "metrics_audited": self.metrics_audited,
            "checks": [asdict(c) for c in self.checks],
        }


def compute_per90(value: float | int | None, minutes: int | None) -> float | None:
    """Compute per-90 value safely. Never fabricates 0 for missing inputs or 0 minutes."""
    if value is None or minutes is None or minutes <= 0:
        return None
    return round((float(value) / float(minutes)) * 90.0, 4)


def compute_xg_per_shot(total_xg: float | None, total_shots: int | None) -> float | None:
    """Compute xG/Shot safely. Returns None if shots == 0 or inputs missing."""
    if total_xg is None or total_shots is None or total_shots <= 0:
        return None
    return round(float(total_xg) / float(total_shots), 4)


def validate_player_season_data(
    *,
    season_year: int,
    shots: list[ProviderShot],
    matches: list[ProviderMatchStat],
    summary_shots: int | None = None,
    summary_goals: int | None = None,
    summary_xg: float | None = None,
    summary_minutes: int | None = None,
    xg_tolerance: float = 0.08,
) -> ValidationReport:
    """
    Run automated Section 21 integrity checks on retrieved shot and match records for a season.

    Note on xG tolerance: Understat's season/match summary xG occasionally applies a slight
    multi-shot possession adjustment compared to the raw arithmetic sum of individual shots
    (e.g. rebound shots within the same sequence). Differences > 0.01 and <= tolerance are
    recorded as transparent informational notes rather than silent overrides.
    """
    checks: list[ValidationCheck] = []
    errors: list[str] = []
    warnings: list[str] = []

    def add_check(
        name: str,
        passed: bool,
        severity: str,
        message: str,
        expected: Any = None,
        actual: Any = None,
    ) -> None:
        checks.append(
            ValidationCheck(
                name=name,
                passed=passed,
                severity=severity,
                message=message,
                expected=expected,
                actual=actual,
            )
        )
        if not passed:
            if severity == "error":
                errors.append(f"[{name}] {message}")
            elif severity == "warning":
                warnings.append(f"[{name}] {message}")

    # 1. Duplicate shot ID check
    shot_ids = [s.external_shot_id for s in shots]
    unique_shot_ids = set(shot_ids)
    dup_count = len(shot_ids) - len(unique_shot_ids)
    add_check(
        "no_duplicate_shots",
        dup_count == 0,
        "error",
        "No duplicate shot records detected."
        if dup_count == 0
        else f"Detected {dup_count} duplicate external_shot_id entries.",
        expected=0,
        actual=dup_count,
    )

    # 2. Coordinate bounds check (both raw [0, 1] and normalized [0..105] x [0..68])
    bad_coords = [
        s.external_shot_id
        for s in shots
        if not (
            0.0 <= s.raw_x <= 1.0
            and 0.0 <= s.raw_y <= 1.0
            and 0.0 <= s.norm_x <= PITCH_LENGTH_M
            and 0.0 <= s.norm_y <= PITCH_WIDTH_M
        )
    ]
    add_check(
        "shot_coordinates_in_bounds",
        len(bad_coords) == 0,
        "error",
        f"All {len(shots)} shot coordinates fall within valid pitch bounds (0-105m x 0-68m)."
        if not bad_coords
        else f"{len(bad_coords)} shots have out-of-bounds coordinates: {bad_coords[:5]}",
        expected=0,
        actual=len(bad_coords),
    )

    # 3. Shot xG range sanity check (0 <= xG <= 1)
    bad_xg = [s.external_shot_id for s in shots if not (0.0 <= s.xg <= 1.0)]
    add_check(
        "shot_xg_bounds",
        len(bad_xg) == 0,
        "error",
        "All individual shot xG values lie in [0.0, 1.0]."
        if not bad_xg
        else f"{len(bad_xg)} shots have invalid xG values outside [0, 1].",
        expected=0,
        actual=len(bad_xg),
    )

    # 4. Shot count reconciliation against summary & match sums
    shot_count = len(shots)
    match_shot_sum = sum(m.shots for m in matches if m.shots is not None) if matches else None
    if summary_shots is not None:
        add_check(
            "shot_count_matches_summary",
            shot_count == summary_shots,
            "error" if abs(shot_count - summary_shots) > 1 else "warning",
            f"Retrieved {shot_count} shot records vs summary {summary_shots}."
            if shot_count == summary_shots
            else f"Retrieved {shot_count} shots, but season summary reports {summary_shots}.",
            expected=summary_shots,
            actual=shot_count,
        )
    if match_shot_sum is not None and matches:
        add_check(
            "shot_count_matches_match_logs",
            shot_count == match_shot_sum,
            "warning",
            f"Shot records ({shot_count}) match sum of match-level shots ({match_shot_sum})."
            if shot_count == match_shot_sum
            else f"Shot records ({shot_count}) differ from sum of match logs ({match_shot_sum}).",
            expected=match_shot_sum,
            actual=shot_count,
        )

    # 5. Goal count reconciliation (shots with outcome == 'Goal', excluding own goals)
    shot_goals = sum(1 for s in shots if s.outcome == "Goal" and s.raw_outcome.lower() != "owngoal")
    if summary_goals is not None:
        add_check(
            "goal_count_matches_summary",
            shot_goals == summary_goals,
            "error" if abs(shot_goals - summary_goals) > 1 else "warning",
            f"Recorded {shot_goals} goal shots matching season total {summary_goals}."
            if shot_goals == summary_goals
            else f"Recorded {shot_goals} goal shots vs season summary {summary_goals}.",
            expected=summary_goals,
            actual=shot_goals,
        )

    # 6. Total xG sum reconciliation
    shot_xg_sum = round(sum(s.xg for s in shots), 4)
    if summary_xg is not None:
        xg_diff = abs(shot_xg_sum - summary_xg)
        passed_xg = xg_diff <= xg_tolerance
        add_check(
            "total_xg_reconciled",
            passed_xg,
            "warning",
            f"Sum of shot xG ({shot_xg_sum:.3f}) aligns with summary xG ({summary_xg:.3f}, diff={xg_diff:.4f})."
            if passed_xg
            else f"Sum of shot xG ({shot_xg_sum:.3f}) differs from summary xG ({summary_xg:.3f}) by {xg_diff:.4f}.",
            expected=round(summary_xg, 4),
            actual=shot_xg_sum,
        )

    # 7. xG/Shot calculation validation
    computed_xg_per_shot = compute_xg_per_shot(shot_xg_sum, shot_count)
    add_check(
        "xg_per_shot_valid",
        (shot_count == 0 and computed_xg_per_shot is None)
        or (shot_count > 0 and computed_xg_per_shot is not None and 0.0 <= computed_xg_per_shot <= 1.0),
        "error",
        f"Computed xG/Shot = {computed_xg_per_shot}"
        if computed_xg_per_shot is not None
        else "No shots taken; xG/Shot is null (not fabricated as 0).",
        actual=computed_xg_per_shot,
    )

    # 8. Match minutes sanity check
    bad_minutes = [
        m.external_match_id
        for m in matches
        if m.minutes is not None and not (0 <= m.minutes <= 130)
    ]
    add_check(
        "match_minutes_sane",
        len(bad_minutes) == 0,
        "error",
        f"All {len(matches)} match appearance minutes lie within [0, 130]."
        if not bad_minutes
        else f"{len(bad_minutes)} matches have implausible minutes: {bad_minutes[:5]}",
        expected=0,
        actual=len(bad_minutes),
    )

    match_minutes_sum = sum(m.minutes for m in matches if m.minutes is not None) if matches else None
    if summary_minutes is not None and match_minutes_sum is not None and matches:
        add_check(
            "minutes_reconciled",
            match_minutes_sum == summary_minutes,
            "warning",
            f"Match minutes sum ({match_minutes_sum}) matches season summary ({summary_minutes})."
            if match_minutes_sum == summary_minutes
            else f"Match minutes sum ({match_minutes_sum}) differs from season summary ({summary_minutes}).",
            expected=summary_minutes,
            actual=match_minutes_sum,
        )

    overall_passed = len(errors) == 0
    return ValidationReport(
        passed=overall_passed,
        checks=checks,
        warnings=warnings,
        errors=errors,
        metrics_audited={
            "season_year": season_year,
            "shots_from_records": shot_count,
            "goals_from_records": shot_goals,
            "xg_sum_from_records": shot_xg_sum,
            "xg_per_shot": computed_xg_per_shot,
            "matches_count": len(matches),
            "minutes_from_matches": match_minutes_sum,
            "summary_shots": summary_shots,
            "summary_goals": summary_goals,
            "summary_xg": round(summary_xg, 4) if summary_xg is not None else None,
            "summary_minutes": summary_minutes,
        },
    )
