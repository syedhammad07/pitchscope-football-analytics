import time
from typing import Any

import numpy as np
from scipy.cluster.vq import kmeans2
from scipy.spatial.distance import cdist
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.analytics.expectations import (
    POSITION_EVALUATION_SPECS,
    extract_metric_value,
    percentile_rank,
)
from app.models.entities import Competition, MarketValue, Player, PlayerSeasonSummary, Season
from app.providers.base import CANONICAL_POSITIONS

# Short in-memory TTL cache for heavy positional clustering matrices (keyed by DB URL so tests stay isolated)
_MATRIX_CACHE: dict[tuple[str, str, int, str | None], tuple[float, dict[str, Any]]] = {}
_MATRIX_CACHE_TTL_SEC = 90.0


def invalidate_ml_cache() -> None:
    _MATRIX_CACHE.clear()


def _silhouette_score(X: np.ndarray, labels: np.ndarray) -> float | None:
    """Exact mean silhouette coefficient in [-1, 1] without external sklearn dependency."""
    n = len(X)
    unique_labels = np.unique(labels)
    if n < 4 or len(unique_labels) < 2 or len(unique_labels) >= n:
        return None
    dists = cdist(X, X, metric="euclidean")
    sil_vals: list[float] = []
    for i in range(n):
        own_mask = labels == labels[i]
        own_count = int(np.sum(own_mask)) - 1
        a_i = float(np.sum(dists[i, own_mask]) / own_count) if own_count > 0 else 0.0
        b_i = float("inf")
        for lbl in unique_labels:
            if lbl == labels[i]:
                continue
            other_mask = labels == lbl
            if np.any(other_mask):
                mean_d = float(np.mean(dists[i, other_mask]))
                if mean_d < b_i:
                    b_i = mean_d
        denom = max(a_i, b_i)
        sil_vals.append((b_i - a_i) / denom if denom > 1e-12 else 0.0)
    return round(float(np.mean(sil_vals)), 3)


def _name_archetype(pos: str, centroid_z: np.ndarray, keys: list[str]) -> str:
    """
    Assign a transparent, data-driven playing-style archetype label from the cluster's
    two strongest positive z-score dimensions — never arbitrary hardcoded player labels.
    """
    z_map = {k: float(centroid_z[idx]) for idx, k in enumerate(keys)}
    top_key = max(z_map, key=z_map.get)

    if pos == "GK":
        if z_map.get("gk_sweeper_actions", 0) > 0.4 or z_map.get("pass_accuracy_pct", 0) > 0.4:
            return "Sweeper Distributor"
        if z_map.get("gk_save_pct", 0) > 0.35 or z_map.get("gk_saves", 0) > 0.35:
            return "High-Volume Shot-Stopper"
        return "Balanced Positional Keeper"

    if pos == "CB":
        if z_map.get("progressive_passes", 0) > 0.45 or z_map.get("progressive_carries", 0) > 0.45:
            return "Ball-Playing Centre-Back"
        if z_map.get("tackles_won", 0) > 0.45 or z_map.get("interceptions", 0) > 0.45:
            return "Front-Foot Stopper"
        if z_map.get("clearances", 0) > 0.45 or z_map.get("aerial_duels_won", 0) > 0.45:
            return "Aerial Box Defender"
        return "Balanced Anchor Centre-Back"

    if pos == "FB":
        if z_map.get("xa", 0) > 0.45 or z_map.get("crosses_completed", 0) > 0.45 or z_map.get("key_passes", 0) > 0.45:
            return "Attacking Wing-Back"
        if z_map.get("progressive_passes", 0) > 0.45 or z_map.get("progressive_carries", 0) > 0.45:
            return "Inverted / Progressive Full-Back"
        if z_map.get("tackles_won", 0) > 0.45 or z_map.get("interceptions", 0) > 0.45:
            return "Defensive Full-Back"
        return "Two-Way Full-Back"

    if pos == "CDM":
        if z_map.get("progressive_passes", 0) > 0.45 or z_map.get("passes_into_final_third", 0) > 0.45:
            return "Deep-Lying Playmaker"
        if z_map.get("tackles_won", 0) > 0.45 or z_map.get("interceptions", 0) > 0.45:
            return "Ball-Winning Destroyer"
        if z_map.get("pressures", 0) > 0.45 or z_map.get("ball_recoveries", 0) > 0.45:
            return "Counter-Pressing Anchor"
        return "Balanced Holding Midfielder"

    if pos == "CM":
        if z_map.get("xa", 0) > 0.45 or z_map.get("key_passes", 0) > 0.45:
            return "Creative Mezzala"
        if z_map.get("progressive_passes", 0) > 0.45 or z_map.get("pass_accuracy_pct", 0) > 0.45:
            return "Tempo Controller"
        if z_map.get("tackles_won", 0) > 0.45 or z_map.get("ball_recoveries", 0) > 0.45:
            return "Box-to-Box Engine"
        return "All-Round Central Midfielder"

    if pos == "CAM":
        if z_map.get("goals", 0) > 0.45 or z_map.get("xg", 0) > 0.45:
            return "Shadow Striker"
        if z_map.get("xa", 0) > 0.45 or z_map.get("key_passes", 0) > 0.45 or z_map.get("passes_into_box", 0) > 0.45:
            return "Final-Third Playmaker"
        if z_map.get("dribbles_completed", 0) > 0.45 or z_map.get("progressive_carries", 0) > 0.45:
            return "Ball-Carrying Creator"
        return "Connector Attacking Mid"

    if pos == "W":
        if z_map.get("goals", 0) > 0.45 or z_map.get("xg", 0) > 0.45:
            return "Inside Forward"
        if z_map.get("dribbles_completed", 0) > 0.45 or z_map.get("progressive_carries", 0) > 0.45:
            return "Direct Ball-Carrier"
        if z_map.get("xa", 0) > 0.45:
            return "Wide Playmaker"
        return "Balanced Wide Attacker"

    # ST / CF
    if top_key in {"goals", "xg", "xg_per_shot", "touches_in_box"} and z_map.get(top_key, 0) > 0.35:
        return "Penalty-Box Poacher"
    if z_map.get("xa", 0) > 0.45 or z_map.get("pressures", 0) > 0.45:
        return "Pressing Link-Up Forward"
    if z_map.get("aerial_duels_won", 0) > 0.5:
        return "Target Centre-Forward"
    return "Complete Forward"


def build_position_feature_matrix(
    db: Session,
    *,
    position: str,
    min_minutes: int = 270,
    competition_code: str | None = None,
) -> dict[str, Any]:
    """
    Build a clean, standardized z-score feature matrix for all eligible players in `position`,
    run validated K-Means playing-style clustering, and compute positional composite percentiles.
    """
    pos = position.upper()
    if pos not in POSITION_EVALUATION_SPECS:
        raise ValueError(f"Unsupported canonical position '{position}'.")

    db_url = str(db.bind.url) if db.bind is not None else "unknown"
    cache_key = (db_url, pos, min_minutes, competition_code)
    if ":memory:" not in db_url:
        hit = _MATRIX_CACHE.get(cache_key)
        if hit and (time.monotonic() - hit[0]) < _MATRIX_CACHE_TTL_SEC:
            return hit[1]

    specs = POSITION_EVALUATION_SPECS[pos]
    keys = [s.key for s in specs]

    stmt = (
        select(PlayerSeasonSummary, Player, Season, Competition)
        .join(Player, PlayerSeasonSummary.player_id == Player.id)
        .join(Season, PlayerSeasonSummary.season_id == Season.id)
        .join(Competition, Season.competition_id == Competition.id)
        .where(
            PlayerSeasonSummary.canonical_position == pos,
            PlayerSeasonSummary.minutes >= min_minutes,
        )
        .order_by(desc(PlayerSeasonSummary.minutes))
    )
    if competition_code:
        stmt = stmt.where(Competition.code == competition_code)

    raw_rows = db.execute(stmt).all()

    # Keep highest-minutes season record per distinct player so a player isn't double-counted in clustering
    dedup_rows = []
    seen_pids: set[int] = set()
    for row in raw_rows:
        pid = row[1].id
        if pid not in seen_pids:
            seen_pids.add(pid)
            dedup_rows.append(row)

    if not dedup_rows:
        return {
            "position": pos,
            "position_label": CANONICAL_POSITIONS[pos],
            "player_count": 0,
            "min_minutes": min_minutes,
            "silhouette_score": None,
            "clusters": [],
            "players": [],
            "keys": keys,
            "Z": np.empty((0, len(keys))),
        }

    # Latest synced market values lookup
    mv_rows = db.execute(
        select(MarketValue).order_by(desc(MarketValue.observation_date))
    ).scalars().all()
    latest_mv: dict[int, float] = {}
    for mv in mv_rows:
        if mv.player_id not in latest_mv:
            latest_mv[mv.player_id] = mv.value_eur

    # Extract raw feature matrix (imputing rare missing cells with column median, never fabricated zero)
    raw_matrix = np.full((len(dedup_rows), len(specs)), np.nan, dtype=np.float64)
    for r_idx, (pss, _p, _s, _c) in enumerate(dedup_rows):
        for c_idx, spec in enumerate(specs):
            val = extract_metric_value(pss, spec)
            if val is not None:
                raw_matrix[r_idx, c_idx] = val

    # Compute column medians safely without All-NaN warnings
    col_medians = np.array(
        [
            float(np.nanmedian(raw_matrix[:, c]))
            if not np.all(np.isnan(raw_matrix[:, c]))
            else 0.0
            for c in range(len(specs))
        ],
        dtype=np.float64,
    )
    filled = np.where(np.isnan(raw_matrix), col_medians, raw_matrix)

    means = np.mean(filled, axis=0)
    stds = np.std(filled, axis=0)
    stds_safe = np.where(stds < 1e-9, 1.0, stds)
    Z = (filled - means) / stds_safe

    # Invert negative-is-better columns (e.g. GK goals conceded) for composite & clustering interpretability
    for c_idx, spec in enumerate(specs):
        if not spec.higher_is_better:
            Z[:, c_idx] = -Z[:, c_idx]

    # Deterministic K-Means playing-style clustering (capped by distinct feature points to avoid empty clusters)
    n = len(dedup_rows)
    distinct_n = len(np.unique(np.round(Z, 4), axis=0))
    if n >= 12 and distinct_n >= 3:
        k = 3
    elif n >= 6 and distinct_n >= 2:
        k = 2
    else:
        k = 1

    if k > 1:
        rng = np.random.default_rng(42)
        centroids, labels = kmeans2(Z, k, minit="++", iter=25, rng=rng)
        sil = _silhouette_score(Z, labels)
    else:
        centroids = np.mean(Z, axis=0, keepdims=True)
        labels = np.zeros(n, dtype=int)
        sil = None

    # Generate distinct, data-grounded archetype names per cluster
    cluster_names: dict[int, str] = {}
    used_names: dict[str, int] = {}
    cluster_summaries: list[dict[str, Any]] = []
    for cid in range(k):
        mask = labels == cid
        c_size = int(np.sum(mask))
        if c_size == 0:
            continue
        base_name = _name_archetype(pos, centroids[cid], keys)
        if base_name in used_names:
            used_names[base_name] += 1
            # Disambiguate using top distinguishing metric
            top_idx = int(np.argmax(centroids[cid]))
            label_name = f"{base_name} ({specs[top_idx].label.split(' /')[0]})"
        else:
            used_names[base_name] = 1
            label_name = base_name
        cluster_names[cid] = label_name

        # Top 3 signature z-score traits for this cluster
        ranked_traits = sorted(
            [(specs[i].label, round(float(centroids[cid, i]), 2)) for i in range(len(specs))],
            key=lambda x: x[1],
            reverse=True,
        )[:3]
        cluster_summaries.append(
            {
                "cluster_id": cid,
                "archetype": label_name,
                "player_count": c_size,
                "signature_traits": [{"metric": m, "z_score": z} for m, z in ranked_traits],
            }
        )

    # Compute per-player composite percentile & bundle records
    col_lists = [filled[:, c_idx].tolist() for c_idx in range(len(specs))]
    weights = [s.weight for s in specs]
    total_w = sum(weights)

    players_out: list[dict[str, Any]] = []
    for r_idx, (pss, p, season, comp) in enumerate(dedup_rows):
        pcts = [
            percentile_rank(
                float(filled[r_idx, c_idx]),
                col_lists[c_idx],
                higher_is_better=specs[c_idx].higher_is_better,
            )
            for c_idx in range(len(specs))
        ]
        composite = round(sum(pct * w for pct, w in zip(pcts, weights)) / total_w, 1)
        cid = int(labels[r_idx])
        players_out.append(
            {
                "player_id": p.id,
                "player_name": p.full_name,
                "team_name": pss.team_name,
                "position": pos,
                "competition_code": comp.code,
                "competition_name": comp.name,
                "season_year": season.start_year,
                "season_label": season.label,
                "matches": pss.matches,
                "minutes": pss.minutes,
                "goals": pss.goals,
                "assists": pss.assists,
                "xg": round(pss.xg, 2) if pss.xg is not None else None,
                "xa": round(pss.xa, 2) if pss.xa is not None else None,
                "composite_percentile": composite,
                "cluster_id": cid,
                "archetype": cluster_names.get(cid, "Balanced"),
                "market_value_eur": latest_mv.get(p.id),
                "feature_values": {
                    specs[c_idx].key: round(float(filled[r_idx, c_idx]), 3)
                    for c_idx in range(len(specs))
                },
                "feature_percentiles": {
                    specs[c_idx].key: pcts[c_idx] for c_idx in range(len(specs))
                },
                "z_vector": Z[r_idx].tolist(),
            }
        )

    players_out.sort(key=lambda x: x["composite_percentile"], reverse=True)
    result = {
        "position": pos,
        "position_label": CANONICAL_POSITIONS[pos],
        "player_count": n,
        "min_minutes": min_minutes,
        "silhouette_score": sil,
        "validation_note": (
            f"K-Means (k={k}) over {len(specs)} standardized per-90 {pos} metrics across {n} peers "
            f"(>= {min_minutes}'). Mean silhouette coefficient = {sil if sil is not None else 'N/A'}."
        ),
        "clusters": cluster_summaries,
        "players": players_out,
        "keys": keys,
    }
    if ":memory:" not in db_url:
        _MATRIX_CACHE[cache_key] = (time.monotonic(), result)
    return result


def find_similar_players(
    db: Session,
    *,
    player_id: int,
    position_override: str | None = None,
    min_minutes: int = 270,
    limit: int = 8,
) -> dict[str, Any]:
    """
    Cosine-similarity scouting matcher: finds the most statistically similar players
    within the same canonical positional framework using standardized per-90 vectors.
    """
    player = db.get(Player, player_id)
    if player is None:
        raise ValueError(f"Player {player_id} not found.")

    # Resolve target's highest-minutes summary
    target_row = db.execute(
        select(PlayerSeasonSummary, Season, Competition)
        .join(Season, PlayerSeasonSummary.season_id == Season.id)
        .join(Competition, Season.competition_id == Competition.id)
        .where(PlayerSeasonSummary.player_id == player_id)
        .order_by(desc(PlayerSeasonSummary.minutes))
        .limit(1)
    ).first()
    if not target_row:
        raise ValueError(f"No statistical season data available for {player.full_name}.")

    target_pss, target_season, target_comp = target_row
    pos = (
        position_override.upper()
        if position_override and position_override.upper() in CANONICAL_POSITIONS
        else (target_pss.canonical_position or player.primary_position or "ST")
    )

    # Ensure target player is included even if their minutes are slightly below default threshold
    eff_min = min(min_minutes, target_pss.minutes or min_minutes)
    matrix = build_position_feature_matrix(db, position=pos, min_minutes=max(90, eff_min))
    target_entry = next((x for x in matrix["players"] if x["player_id"] == player_id), None)
    if target_entry is None:
        return {
            "target_player_id": player_id,
            "target_player_name": player.full_name,
            "position": pos,
            "archetype": None,
            "similar_players": [],
            "note": f"{player.full_name} does not have enough minutes in {pos} for similarity matching.",
        }

    t_vec = np.asarray(target_entry["z_vector"], dtype=np.float64)
    t_norm = float(np.linalg.norm(t_vec))
    specs = POSITION_EVALUATION_SPECS[pos]

    matches: list[dict[str, Any]] = []
    for cand in matrix["players"]:
        if cand["player_id"] == player_id:
            continue
        c_vec = np.asarray(cand["z_vector"], dtype=np.float64)
        c_norm = float(np.linalg.norm(c_vec))
        if t_norm < 1e-9 or c_norm < 1e-9:
            cos_sim = 0.0
        else:
            cos_sim = float(np.dot(t_vec, c_vec) / (t_norm * c_norm))
        # Map cosine [-1, 1] -> intuitive similarity percentage [0, 100]
        sim_pct = round(max(0.0, min(100.0, ((cos_sim + 1.0) / 2.0) * 100.0)), 1)

        # Highlight top 2 shared statistical traits (both players > +0.3 z-score)
        shared = [
            specs[i].label
            for i in range(len(specs))
            if t_vec[i] > 0.3 and c_vec[i] > 0.3
        ][:2]

        matches.append(
            {
                "player_id": cand["player_id"],
                "player_name": cand["player_name"],
                "team_name": cand["team_name"],
                "competition_name": cand["competition_name"],
                "season_label": cand["season_label"],
                "minutes": cand["minutes"],
                "composite_percentile": cand["composite_percentile"],
                "archetype": cand["archetype"],
                "market_value_eur": cand["market_value_eur"],
                "similarity_pct": sim_pct,
                "cosine_raw": round(cos_sim, 3),
                "shared_traits": shared,
            }
        )

    matches.sort(key=lambda x: (-x["similarity_pct"], -x["composite_percentile"]))
    return {
        "target_player_id": player.id,
        "target_player_name": player.full_name,
        "target_team": target_pss.team_name,
        "target_competition": f"{target_comp.name} {target_season.label}",
        "position": pos,
        "position_label": CANONICAL_POSITIONS[pos],
        "archetype": target_entry["archetype"],
        "composite_percentile": target_entry["composite_percentile"],
        "peer_pool_size": matrix["player_count"],
        "silhouette_score": matrix["silhouette_score"],
        "similar_players": matches[:limit],
    }
