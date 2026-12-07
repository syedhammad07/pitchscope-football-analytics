from typing import Any

from sqlalchemy.orm import Session

from app.analytics.scouting_ml import build_position_feature_matrix
from app.providers.base import CANONICAL_POSITIONS


def run_scouting_recommender(
    db: Session,
    *,
    position: str = "ALL",
    competition_code: str | None = None,
    archetype: str | None = None,
    preset: str = "all",  # "all" | "outperformers" | "underrated" | "value"
    min_minutes: int = 270,
    min_percentile: float = 0.0,
    max_budget_eur: float | None = None,
    limit: int = 35,
) -> dict[str, Any]:
    """
    Section 23A & 23B — Scouting Talent Identification & Transfer Recommendation Engine.
    Combines validated positional percentiles, playing-style archetypes, playing-time reliability,
    and Transfermarkt budget constraints (when synced) into transparent, evidence-backed shortlists.
    """
    pos_list = (
        list(CANONICAL_POSITIONS.keys())
        if position.upper() == "ALL"
        else [position.upper()]
    )

    all_candidates: list[dict[str, Any]] = []
    cluster_catalog: list[dict[str, Any]] = []
    silhouettes: list[float] = []

    for pos in pos_list:
        if pos not in CANONICAL_POSITIONS:
            continue
        mat = build_position_feature_matrix(
            db,
            position=pos,
            min_minutes=min_minutes,
            competition_code=competition_code,
        )
        if mat["silhouette_score"] is not None:
            silhouettes.append(mat["silhouette_score"])
        for c in mat["clusters"]:
            cluster_catalog.append({"position": pos, **c})

        for p in mat["players"]:
            comp_pct = p["composite_percentile"]
            mins = p["minutes"] or 0
            mv = p["market_value_eur"]
            goals = p["goals"] or 0
            xg = p["xg"] or 0.0
            xa = p["xa"] or 0.0

            # Underrated signal: strong underlying positional output (>= 68th pct) without headline goal totals
            # OR underlying expected contribution exceeds raw goals (unlucky finishing / high progression)
            is_underrated = comp_pct >= 68.0 and (
                (pos in {"ST", "W", "CAM"} and (xg - goals >= 0.8 or xa >= 2.5))
                or (pos in {"CB", "FB", "CDM", "CM", "GK"} and comp_pct >= 72.0)
            )
            is_outperformer = comp_pct >= 75.0

            # Transparent Suitability Score (0–100)
            mins_reliability = min(100.0, (mins / 1500.0) * 100.0)
            suitability = round(comp_pct * 0.78 + mins_reliability * 0.22, 1)

            # Budget alignment bonus/penalty only when max_budget_eur AND market_value exist
            budget_status = "Market value not synced"
            if mv is not None:
                if max_budget_eur is not None:
                    if mv <= max_budget_eur:
                        budget_status = f"Within budget (€{mv / 1e6:.1f}M <= €{max_budget_eur / 1e6:.1f}M)"
                        suitability = min(100.0, round(suitability + 4.0, 1))
                    else:
                        budget_status = f"Above budget (€{mv / 1e6:.1f}M)"
                else:
                    budget_status = f"Est. €{mv / 1e6:.1f}M (Transfermarkt)"

            # Evidence bullets explaining WHY this player surfaced
            reasons: list[str] = [
                f"{comp_pct:.1f}th composite percentile among {mat['player_count']} {pos} peers",
                f"Style profile: {p['archetype']}",
            ]
            top_feats = sorted(
                p["feature_percentiles"].items(), key=lambda kv: kv[1], reverse=True
            )[:2]
            if top_feats:
                reasons.append(
                    "Top axes: "
                    + ", ".join(f"{k.replace('_', ' ')} ({v:.0f}th)" for k, v in top_feats)
                )

            all_candidates.append(
                {
                    "player_id": p["player_id"],
                    "player_name": p["player_name"],
                    "team_name": p["team_name"],
                    "position": pos,
                    "position_label": CANONICAL_POSITIONS[pos],
                    "competition_code": p["competition_code"],
                    "competition_name": p["competition_name"],
                    "season_label": p["season_label"],
                    "season_year": p["season_year"],
                    "matches": p["matches"],
                    "minutes": mins,
                    "goals": goals,
                    "assists": p["assists"],
                    "xg": p["xg"],
                    "xa": p["xa"],
                    "composite_percentile": comp_pct,
                    "suitability_score": suitability,
                    "archetype": p["archetype"],
                    "market_value_eur": mv,
                    "budget_status": budget_status,
                    "tags": [
                        *(["Peer Outperformer"] if is_outperformer else []),
                        *(["Underrated Signal"] if is_underrated else []),
                    ],
                    "reasons": reasons,
                }
            )

    # Apply preset & filter constraints
    filtered = [c for c in all_candidates if c["composite_percentile"] >= min_percentile]
    if archetype:
        filtered = [c for c in filtered if archetype.lower() in c["archetype"].lower()]
    if preset == "outperformers":
        filtered = [c for c in filtered if c["composite_percentile"] >= 75.0]
    elif preset == "underrated":
        filtered = [c for c in filtered if "Underrated Signal" in c["tags"]]
    elif preset == "value":
        valued = [c for c in filtered if c["market_value_eur"] is not None]
        # If few players have synced market values, keep high-percentile candidates while noting coverage
        filtered = valued if valued else [c for c in filtered if c["composite_percentile"] >= 72.0]

    if max_budget_eur is not None:
        filtered = [
            c
            for c in filtered
            if c["market_value_eur"] is not None and c["market_value_eur"] <= max_budget_eur
        ]

    filtered.sort(key=lambda x: (-x["suitability_score"], -x["composite_percentile"]))
    valued_count = sum(1 for c in all_candidates if c["market_value_eur"] is not None)

    return {
        "filters": {
            "position": position.upper(),
            "competition_code": competition_code,
            "archetype": archetype,
            "preset": preset,
            "min_minutes": min_minutes,
            "min_percentile": min_percentile,
            "max_budget_eur": max_budget_eur,
        },
        "summary": {
            "total_evaluated": len(all_candidates),
            "matching_candidates": len(filtered),
            "players_with_synced_market_value": valued_count,
            "avg_cluster_silhouette": round(sum(silhouettes) / len(silhouettes), 3)
            if silhouettes
            else None,
        },
        "available_archetypes": sorted({c["archetype"] for c in cluster_catalog}),
        "clusters": cluster_catalog,
        "recommendations": filtered[:limit],
        "notes": [
            f"Evaluated {len(all_candidates)} eligible players (>= {min_minutes}' played) using position-specific per-90 peer percentiles and K-Means style clustering.",
            f"Market value / budget filtering uses synced Transfermarkt records ({valued_count} players currently synced). Sync additional players in Financial Value to expand budget coverage.",
        ],
    }
