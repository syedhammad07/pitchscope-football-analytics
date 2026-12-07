# PitchScope — Analytical Methodology & Statistical Reference

This document specifies the exact mathematical definitions, coordinate normalization rules, data-honesty guarantees, and known limitations used across PitchScope's deterministic analytics engines.

---

## 1. Non-Negotiable Data Integrity Rules

1. **Zero Fabricated Data:** No placeholder, random, or LLM-generated numbers are ever written to the database or rendered as measurements.
2. **Source Separation:** Incompatible provider xG models (e.g., StatsBomb xG vs Understat xG) are never silently summed or blended into a single season aggregate.
3. **Explicit Disclosure of Missingness:** Where a provider does not expose a metric (for example, StatsBomb Open Data supplies pre-shot xG rather than true Post-Shot xG `PSxG` for goalkeepers), the metric is returned as `null` and listed in `unavailable_metrics`.
4. **Separation of Deterministic Calculation and Interpretation:** All KPIs, percentiles, `xT`, `PAdj`, clusters, and game-state tables are computed deterministically in Python (`backend/app/analytics/`). Narrative summaries cite those computed outputs rather than inventing metrics.

---

## 2. Spatial Coordinate Normalization

All pitch coordinates are normalized to a standard FIFA metric pitch of **$105.0\text{ m} \times 68.0\text{ m}$** attacking left-to-right ($x = 0$ own goal line, $x = 105$ opponent goal line; $y = 0$ left touchline, $y = 68$ right touchline):

- **StatsBomb Open Data** (`120 × 80` yards):
  $$x_{\text{norm}} = \frac{x_{\text{sb}}}{120} \times 105.0, \qquad y_{\text{norm}} = \frac{y_{\text{sb}}}{80} \times 68.0$$
- **Understat** (`[0, 1] × [0, 1]`):
  $$x_{\text{norm}} = x_{\text{us}} \times 105.0, \qquad y_{\text{norm}} = (1 - y_{\text{us}}) \times 68.0$$

### Tactical Zones
- **5-Lane Width Corridors:** Left Wing `[0, 13.84]`, Left Half-Space `[13.84, 24.84]`, Central Corridor `[24.84, 43.16]`, Right Half-Space `[43.16, 54.16]`, Right Wing `[54.16, 68.0]`.
- **Zone 14:** Central pre-box creative corridor $x \in [70.0, 88.5]\text{ m},\; y \in [20.16, 47.84]\text{ m}$.
- **Shooting Heatmaps:** 2D Gaussian Kernel Density Estimation (KDE) evaluated strictly over genuine shot coordinates (never presented as player movement heatmaps).

---

## 3. Expected Threat (`xT`) Surface

PitchScope implements Karun Singh's published **$12 \times 8$ Expected Threat (`xT`) matrix** (`XT_GRID` in `backend/app/analytics/tactical.py`) mapped onto $105\text{ m} \times 68\text{ m}$.

For every verified completed `Pass` and `ProgressiveCarry` moving the ball from $(x_1, y_1)$ to $(x_2, y_2)$:

$$\Delta xT = xT(\text{col}(x_2), \text{row}(y_2)) - xT(\text{col}(x_1), \text{row}(y_1))$$

- **Total xT Added:** Sum of all positive $\Delta xT > 0$, decomposed into **Pass xT** and **Carry xT**.
- **Net xT:** Sum of all $\Delta xT$ including negative backward actions (reported transparently alongside positive threat added).
- **xT / 90:** $(\text{Total xT Added} / \text{Season Minutes}) \times 90$.

---

## 4. Possession-Adjusted (`PAdj`) Defensive Metrics

Implemented in `backend/app/analytics/context_adjusted.py`.

For each match $m$, team possession is estimated via the standard StatsBomb **pass-share proxy**:

$$p_m = \frac{\text{Team Attempted Passes}_m}{\text{Team Attempted Passes}_m + \text{Opponent Attempted Passes}_m}$$

Each match's defensive actions (`tackles`, `tackles_won`, `interceptions`, `pressures`, `clearances`, `ball_recoveries`) are multiplied by the published **StatsBomb Sigmoid Multiplier**:

$$M(p_m) = \frac{2}{1 + e^{-10 (p_m - 0.5)}}$$

- At $p_m = 0.50$, $M = 1.000$ (neutral).
- For dominant-possession teams ($p_m > 0.50$), $M > 1$ scales defensive volume up to account for reduced out-of-possession opportunity, smoothly bounded below $2.0\times$.
- Per-match adjusted totals are summed across the season and divided by verified minutes to produce **PAdj / 90**.

---

## 5. Game-State Splits (`Drawing` / `Leading` / `Trailing`)

Implemented in `backend/app/analytics/context_adjusted.py`.

- Match scorelines are reconstructed chronologically from recorded `Goal` shots ordered by `(minute, shot_id)`.
- Every shot and pitch event is assigned to the score state **strictly prior** to that action (a goal scored at `0–0` is credited to `Drawing`, not `Leading`).
- Per-90 rates per game state are computed **only when estimated minutes in that state are $\ge 25'$**; smaller samples return `null` to prevent extreme small-sample noise.
- Any fixture where recorded shot-goals differ from the final scoreline (typically own goals) or where partial-match minutes are proportionally allocated is disclosed explicitly in `methodology_notes`.

---

## 6. Positional Peer Percentiles, K-Means Archetypes & Cosine Similarity

- **8 Canonical Positions:** Every raw provider position is mapped deterministically to `GK`, `CB`, `FB`, `CDM`, `CM`, `CAM`, `W`, or `ST`.
- **Empirical Percentile Rank:** Computed within same-position peers meeting minimum minutes thresholds (`higher_is_better=False` inverted for metrics like Goals Conceded / 90).
- **K-Means Playing-Style Archetypes** (`backend/app/analytics/scouting_ml.py`): Features are standardized to $z$-scores per canonical role, clustered via `scipy.cluster.vq.kmeans2`, validated with mean **Silhouette Score**, and labeled deterministically from cluster centroid signature traits.
- **Cosine Similarity:** Measures directional similarity between standardized positional feature vectors:
  $$\text{Sim}(u, v) = \frac{u \cdot v}{\|u\|_2 \|v\|_2}, \qquad \text{Similarity \%} = \frac{\text{Sim}(u, v) + 1}{2} \times 100$$

---

## 7. Known Limitations

1. **Event Data vs Optical Tracking:** StatsBomb Open Data captures on-ball actions and shot freeze frames, not continuous 25 Hz off-ball player coordinates; off-ball pressing traps and decoy runs are not directly observable.
2. **Pass-Share vs Clock Possession:** Match pass-share closely tracks ball possession but can differ slightly from stop-watch possession in extreme direct-play fixtures.
3. **Cross-Era Comparisons:** Comparing players across eras (e.g., 2003/04 Premier League vs 2023/24 Bundesliga) does not apply tactical era or league-strength elo adjustments; competition context is always surfaced alongside comparisons.
4. **Transfermarkt Valuation Coverage:** Market values are fetched on demand from live Transfermarkt endpoints; fee reliability explicitly separates `confirmed_or_reported`, `free_transfer`, `loan`, and `undisclosed_or_unknown`.
