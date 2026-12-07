from typing import Any

from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.analytics.expectations import evaluate_player_expectations
from app.models.entities import MarketValue, Player, PlayerSeasonSummary, Transfer
from app.providers.base import CANONICAL_POSITIONS


def evaluate_financial_performance(
    db: Session,
    *,
    player_id: int,
    season_year: int | None = None,
    position_override: str | None = None,
) -> dict[str, Any]:
    """
    Phase 6 Transfer Fee & Financial Performance Engine.
    - Strictly distinguishes confirmed/reported transfer fees from estimated market values.
    - Never uses goals or goal contributions as the primary financial measure for GKs or defenders.
    - Returns three separate verdicts: Sporting Performance, Financial Performance, Transfer Value.
    """
    player = db.get(Player, player_id)
    if player is None:
        raise ValueError(f"Player {player_id} not found.")

    transfers = db.execute(
        select(Transfer)
        .where(Transfer.player_id == player_id)
        .order_by(desc(Transfer.transfer_date))
    ).scalars().all()

    valuations = db.execute(
        select(MarketValue)
        .where(MarketValue.player_id == player_id)
        .order_by(MarketValue.observation_date)
    ).scalars().all()

    summaries = db.execute(
        select(PlayerSeasonSummary).where(PlayerSeasonSummary.player_id == player_id)
    ).scalars().all()

    total_apps = sum(s.matches or 0 for s in summaries)
    total_mins = sum(s.minutes or 0 for s in summaries)
    total_ga = sum((s.goals or 0) + (s.assists or 0) for s in summaries)

    season_pss = None
    if season_year is not None:
        season_pss = next(
            (s for s in summaries if s.season and s.season.start_year == season_year),
            None,
        )
    evaluated_pos = (
        position_override.upper()
        if position_override and position_override.upper() in CANONICAL_POSITIONS
        else ((season_pss.canonical_position if season_pss else None) or player.primary_position or "ST")
    )

    # Attempt to pull deterministic sporting evaluation for context
    sporting_composite: float | None = None
    sporting_class = "Insufficient data"
    if season_year is not None:
        try:
            exp = evaluate_player_expectations(
                db,
                player_id=player_id,
                season_year=season_year,
                position_override=evaluated_pos,
            )
            sporting_composite = exp.get("composite_percentile")
            sporting_class = exp.get("classification", "Insufficient data")
        except ValueError:
            pass

    if not transfers and not valuations:
        return {
            "player_id": player.id,
            "player_name": player.full_name,
            "position_evaluated": evaluated_pos,
            "has_financial_data": False,
            "source": None,
            "summary": None,
            "evaluations": {
                "sporting_performance": sporting_class,
                "financial_performance": "Insufficient evidence",
                "transfer_value": "Insufficient evidence",
            },
            "notes": [
                "No transfer history or market-value records have been synced for this player yet.",
                "Use 'Sync Transfermarkt' to retrieve real historical transfers and valuations.",
            ],
            "transfers": [],
            "market_value_history": [],
        }

    # Latest permanent paid transfer (or latest significant move)
    paid_transfers = [
        t for t in transfers if t.fee_eur is not None and t.fee_eur > 0 and t.fee_type == "permanent_transfer"
    ]
    latest_paid = paid_transfers[0] if paid_transfers else (transfers[0] if transfers else None)

    current_mv = valuations[-1].value_eur if valuations else None
    current_mv_date = valuations[-1].observation_date.isoformat() if valuations else None
    peak_mv_row = max(valuations, key=lambda v: v.value_eur) if valuations else None
    peak_mv = peak_mv_row.value_eur if peak_mv_row else None
    peak_mv_date = peak_mv_row.observation_date.isoformat() if peak_mv_row else None

    fee_eur = latest_paid.fee_eur if latest_paid else None
    mv_change = (
        round(current_mv - fee_eur, 2)
        if current_mv is not None and fee_eur is not None and fee_eur > 0
        else None
    )
    mv_change_pct = (
        round(((current_mv - fee_eur) / fee_eur) * 100.0, 1)
        if mv_change is not None and fee_eur and fee_eur > 0
        else None
    )

    cost_per_app = (
        round(fee_eur / total_apps, 2)
        if fee_eur is not None and fee_eur > 0 and total_apps > 0
        else None
    )
    cost_per_90 = (
        round(fee_eur / (total_mins / 90.0), 2)
        if fee_eur is not None and fee_eur > 0 and total_mins > 0
        else None
    )
    # Strictly restrict Cost per Goal Contribution to attacking roles (ST, W, CAM)
    is_attacking_role = evaluated_pos in {"ST", "W", "CAM"}
    cost_per_ga = (
        round(fee_eur / total_ga, 2)
        if is_attacking_role and fee_eur is not None and fee_eur > 0 and total_ga > 0
        else None
    )

    # Three separate verdicts (Section 10)
    if sporting_composite is None:
        sporting_verdict = "Insufficient sporting baseline"
    elif sporting_composite >= 72:
        sporting_verdict = f"Elite positional output ({sporting_composite:.1f}th percentile for {evaluated_pos})"
    elif sporting_composite >= 55:
        sporting_verdict = f"Strong positional output ({sporting_composite:.1f}th percentile for {evaluated_pos})"
    elif sporting_composite >= 40:
        sporting_verdict = f"Solid / expected positional output ({sporting_composite:.1f}th percentile for {evaluated_pos})"
    else:
        sporting_verdict = f"Below-average positional output ({sporting_composite:.1f}th percentile for {evaluated_pos})"

    if fee_eur is None:
        fin_verdict = "No paid permanent transfer fee recorded (academy graduate / free / undisclosed)"
    elif fee_eur == 0:
        fin_verdict = (
            f"Zero acquisition fee with current estimated valuation of €{current_mv / 1e6:.1f}M"
            if current_mv
            else "Zero acquisition fee"
        )
    elif mv_change is not None and mv_change >= 0:
        fin_verdict = f"Asset value appreciated by +€{mv_change / 1e6:.1f}M (+{mv_change_pct:.1f}%) above reported fee"
    elif mv_change is not None:
        fin_verdict = f"Estimated market value sits €{abs(mv_change) / 1e6:.1f}M ({mv_change_pct:.1f}%) below reported fee"
    else:
        fin_verdict = "Current market valuation unavailable for fee-to-value comparison"

    # Transfer Value Synthesis
    if sporting_composite is None or (fee_eur is None and current_mv is None):
        transfer_value = "Insufficient evidence"
    elif fee_eur is not None and fee_eur >= 50_000_000:
        if sporting_composite >= 70:
            transfer_value = "Strong performance despite high transfer fee"
        elif sporting_composite >= 50:
            transfer_value = "Reasonable performance relative to investment"
        else:
            transfer_value = "Underperforming relative to transfer expectations"
    elif fee_eur is not None and fee_eur == 0 and sporting_composite >= 60:
        transfer_value = "Excellent performance relative to investment"
    elif (mv_change is not None and mv_change >= 0 and sporting_composite >= 65) or sporting_composite >= 78:
        transfer_value = "Excellent performance relative to investment"
    elif sporting_composite >= 45:
        transfer_value = "Reasonable performance relative to investment"
    else:
        transfer_value = "Underperforming relative to transfer expectations"

    notes = [
        "Market values from Transfermarkt are editorial/crowd estimates, not audited transaction prices.",
        "Transfer fees are tagged by reliability (reported vs confirmed free/loan vs undisclosed).",
    ]
    if not is_attacking_role:
        notes.append(
            f"Cost per goal contribution is intentionally omitted for {evaluated_pos}; "
            "evaluation is anchored to positional percentile output and minutes availability."
        )
    notes.append(
        f"Cost-per-appearance and cost-per-90 figures reflect only matches currently synced in the database ({total_apps} apps, {total_mins} mins)."
    )

    return {
        "player_id": player.id,
        "player_name": player.full_name,
        "position_evaluated": evaluated_pos,
        "has_financial_data": True,
        "source": "transfermarkt",
        "summary": {
            "reference_transfer": {
                "from_club": latest_paid.from_club,
                "to_club": latest_paid.to_club,
                "date": latest_paid.transfer_date.isoformat() if latest_paid.transfer_date else None,
                "fee_eur": latest_paid.fee_eur,
                "fee_type": latest_paid.fee_type,
                "fee_reliability": latest_paid.fee_reliability,
            }
            if latest_paid
            else None,
            "current_market_value_eur": current_mv,
            "current_market_value_date": current_mv_date,
            "peak_market_value_eur": peak_mv,
            "peak_market_value_date": peak_mv_date,
            "market_value_change_vs_fee_eur": mv_change,
            "market_value_change_pct": mv_change_pct,
            "synced_appearances": total_apps,
            "synced_minutes": total_mins,
            "cost_per_appearance_eur": cost_per_app,
            "cost_per_90_eur": cost_per_90,
            "cost_per_goal_contribution_eur": cost_per_ga,
        },
        "evaluations": {
            "sporting_performance": sporting_verdict,
            "financial_performance": fin_verdict,
            "transfer_value": transfer_value,
        },
        "notes": notes,
        "transfers": [
            {
                "id": t.id,
                "from_club": t.from_club,
                "to_club": t.to_club,
                "transfer_date": t.transfer_date.isoformat() if t.transfer_date else None,
                "fee_eur": t.fee_eur,
                "fee_type": t.fee_type,
                "fee_reliability": t.fee_reliability,
                "source": t.source,
            }
            for t in transfers
        ],
        "market_value_history": [
            {
                "date": v.observation_date.isoformat(),
                "value_eur": v.value_eur,
                "club": v.club_at_date,
                "source": v.source,
            }
            for v in valuations
        ],
    }
