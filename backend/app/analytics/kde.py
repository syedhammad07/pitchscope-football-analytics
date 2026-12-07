from typing import Any, Literal

import numpy as np
from scipy.ndimage import gaussian_filter

from app.providers.base import PITCH_LENGTH_M, PITCH_WIDTH_M

HeatmapMode = Literal["frequency", "goals", "xg"]


def compute_shooting_heatmap(
    shots: list[dict[str, Any]],
    *,
    mode: HeatmapMode = "frequency",
    grid_x: int = 42,
    grid_y: int = 28,
    sigma: float = 1.6,
    x_min: float = 52.5,
    x_max: float = PITCH_LENGTH_M,
    y_min: float = 0.0,
    y_max: float = PITCH_WIDTH_M,
) -> dict[str, Any]:
    """
    Generate a deterministic 2D density grid from genuine shot coordinates.
    Explicitly measures SHOT DISTRIBUTION (frequency, goal locations, or xG weight) —
    never player movement or positional touches.
    """
    filtered = shots
    if mode == "goals":
        filtered = [s for s in shots if s.get("outcome") == "Goal"]

    if not filtered:
        return {
            "mode": mode,
            "heatmap_type": "shooting_heatmap",
            "note": (
                "Measures recorded shot distribution only (not player movement). "
                "No shots match the selected filters."
            ),
            "shot_count": 0,
            "total_weight": 0.0,
            "bounds": {"x_min": x_min, "x_max": x_max, "y_min": y_min, "y_max": y_max},
            "grid_x": grid_x,
            "grid_y": grid_y,
            "max_intensity": 0.0,
            "cells": [],
        }

    xs = np.array([float(s["norm_x"]) for s in filtered], dtype=np.float64)
    ys = np.array([float(s["norm_y"]) for s in filtered], dtype=np.float64)

    if mode == "xg":
        weights = np.array([float(s.get("xg", 0.0)) for s in filtered], dtype=np.float64)
    else:
        weights = np.ones(len(filtered), dtype=np.float64)

    # Expand bounds if player took shots from their own half
    effective_x_min = min(x_min, float(np.min(xs)))

    hist, x_edges, y_edges = np.histogram2d(
        xs,
        ys,
        bins=[grid_x, grid_y],
        range=[[effective_x_min, x_max], [y_min, y_max]],
        weights=weights,
    )
    smoothed = gaussian_filter(hist, sigma=sigma, mode="constant", cval=0.0)
    max_val = float(np.max(smoothed)) if smoothed.size else 0.0

    # Emit only non-trivial cells (>= 2% of peak) to keep API payloads crisp and fast
    cells: list[dict[str, float]] = []
    if max_val > 0:
        for ix in range(grid_x):
            cx = float((x_edges[ix] + x_edges[ix + 1]) / 2.0)
            for iy in range(grid_y):
                val = float(smoothed[ix, iy])
                norm_val = val / max_val
                if norm_val >= 0.02:
                    cy = float((y_edges[iy] + y_edges[iy + 1]) / 2.0)
                    cells.append(
                        {
                            "x": round(cx, 2),
                            "y": round(cy, 2),
                            "intensity": round(norm_val, 4),
                            "raw_density": round(val, 5),
                        }
                    )

    # Spatial summary insights (central vs wide, average distance from goal)
    goal_dx = PITCH_LENGTH_M - xs
    goal_dy = ys - (PITCH_WIDTH_M / 2.0)
    avg_dist_m = float(np.mean(np.sqrt(goal_dx**2 + goal_dy**2)))
    central_share = float(np.mean((ys >= 20.16) & (ys <= 47.84)))  # Inside penalty box width (40.32m)

    return {
        "mode": mode,
        "heatmap_type": "shooting_heatmap",
        "note": "Measures recorded shot coordinate density only — not overall player movement.",
        "shot_count": len(filtered),
        "total_weight": round(float(np.sum(weights)), 4),
        "bounds": {
            "x_min": round(effective_x_min, 2),
            "x_max": x_max,
            "y_min": y_min,
            "y_max": y_max,
        },
        "grid_x": grid_x,
        "grid_y": grid_y,
        "max_intensity": round(max_val, 5),
        "spatial_summary": {
            "avg_shot_distance_m": round(avg_dist_m, 2),
            "central_zone_share_pct": round(central_share * 100.0, 1),
            "wide_zone_share_pct": round((1.0 - central_share) * 100.0, 1),
        },
        "cells": cells,
    }
