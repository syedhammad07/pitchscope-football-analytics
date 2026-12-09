# PitchScope — Football Telemetry, Tactical Analytics & Scouting Platform

[![Python 3.12](https://img.shields.io/badge/Python-3.12-3776AB?logo=python&logoColor=white)](https://www.python.org/)
[![FastAPI](https://img.shields.io/badge/FastAPI-0.115+-009688?logo=fastapi&logoColor=white)](https://fastapi.tiangolo.com/)
[![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

**PitchScope** is a full-stack football player analytics, tactical intelligence, and scouting platform supporting **all 8 canonical pitch positions** (`GK`, `CB`, `FB`, `CDM`, `CM`, `CAM`, `W`, `ST`) across **18 major leagues & international tournaments** (44 seasons/editions, zero league cups) — powered strictly by verified event-stream coordinates and live market data with **zero fabricated or simulated statistics**.

---

## Live Preview & Broadcast Competition Theming

PitchScope dynamically adapts its entire visual palette — canvas, cards, typography, charts, tactical pitches, and PNG scouting exports — to the official broadcast identity of each league or tournament, including **Official Premier League App Light-White + Imperial Purple (`#37003c`)** and dark broadcast themes for **La Liga**, **1. Bundesliga**, **Serie A**, **Ligue 1**, **UEFA Champions League**, **UEFA Euro 2024**, **FIFA World Cup**, and **Copa América**.

| Official Premier League Light Mode (`#ffffff` + `#37003c`) | La Liga Multi-Season Dossier (`10` Synced Campaigns) |
| :---: | :---: |
| ![Premier League Light Overview](docs/screenshots/epl-light-overview.png) | ![La Liga Lionel Messi Dossier](docs/screenshots/laliga-messi-events.png) |

| Possession-Adjusted (`PAdj`) & Game-State Splits | 1-Click `1200×675` Broadcast PNG Scouting Card |
| :---: | :---: |
| ![Bundesliga PAdj and Game States](docs/screenshots/bundesliga-padj-states.png) | ![Broadcast Scouting Card Export](docs/screenshots/scouting-card-export.png) |

---

## Verified Dataset Coverage

Seeded reproducibly from official **StatsBomb Open Data** event streams + live **Transfermarkt** transfer & market-value endpoints:

| Metric | Verified Count |
| --- | ---: |
| **Players Indexed** | `5,867` |
| **Full Event-Stream Matches** | `573` |
| **Exact-Coordinate Shots** | `14,767` |
| **Exact-Coordinate Pitch Events** | `206,046` |
| **Player-Season Summaries** | `8,425` |
| **Competitions Covered (44 Editions)** | `18` (Top-5 Leagues, MLS, Indian Super League, FA WSL, Liga F, NWSL, Frauen-Bundesliga + UCL Finals `1999/00–2018/19`, UEFA Euro `2020 & 2024`, FIFA World Cup `1970, 1986, 2018, 2022`, Copa América `2024`, AFCON `2023`, FIFA Women's World Cup `2023`, UEFA Women's Euro `2022 & 2025`) |

---

## Core Capabilities

### 1. Position-Specific Telemetry (All 8 Roles)
- Automatic role classification (`GK`, `CB`, `FB`, `CDM`, `CM`, `CAM`, `W`, `ST`) with manual role override in the header.
- Dedicated positional KPI frameworks (e.g., Goalkeeper save %, clean sheets & transparent pre-shot xG faced; Centre-Back defensive reliability & progression; Midfielder/Winger creation & carrying; Striker finishing efficiency).
- Interactive `105m × 68m` FIFA-proportioned SVG **Shotmaps**, Gaussian **KDE Shooting Heatmaps** (`Frequency`, `Goals`, `xG-Weighted`), and full-pitch **Spatial Event Streams**.

### 2. Pro Tactical Analytics
- **Expected Threat (`xT`) `12×8` Pitch Grid:** Deterministic Karun Singh `12×8` pitch threat surface measuring **Pass xT**, **Carry xT**, **Total xT Added**, and **xT / 90** from verified start→end coordinates.
- **12-Sector Directional Pass Sonar & 5-Lane Control:** 30° radial pass volume/completion chart, **Zone 14** entries, **5-Lane Positional Footprint** (wings, half-spaces, central corridor), and **Pitch Thirds** distribution.
- **Chance Creation & Assist Vectors:** Exact launch-to-reception vectors for verified key passes and goal assists.
- **Match Story Telemetry Sheet:** Click **Story** on any match log row to open the minute-by-minute **Cumulative xG Race**, flipped **Dual-Team Shotmap**, **Team Average Positions & Passing Network**, and **Top Match Performers**.

### 3. Research-Grade Context Adjustment (`PAdj & States`)
- **Possession-Adjusted (`PAdj`) Defensive Metrics:** Match-by-match team pass-share possession normalization using the published **StatsBomb Sigmoid Multiplier** ($M(p) = \frac{2}{1 + e^{-10(p - 0.5)}}$) across Tackles, Interceptions, Pressures, Clearances, and Ball Recoveries.
- **Game-State Splits (`Drawing` / `Leading` / `Trailing`):** Reconstructs exact scorelines from goal timestamps and evaluates shooting, xG/90, xA/90, xT/90, progression, and defensive load strictly prior to each action (with a `≥ 25'` sample-size guard).

### 4. Scouting, ML Clustering & Squad Intelligence
- **Statistically Optimal Best XI (`4-3-3` / `4-2-3-1` / `3-4-2-1`):** Data-driven starting XI on an interactive vertical tactical pitch per league or across all synced competitions.
- **K-Means Playing-Style Archetypes & Cosine Similarity:** Unsupervised positional clustering with Silhouette validation and closest-profile lookalike retrieval.
- **2D Moneyball Scatter Explorer:** Cross-league quadrant explorer across 11 verified metrics with exact cohort median crosshairs and league-colored dots.
- **Team Analysis & Recruitment Gaps:** 8-position squad depth matrix automatically flagging thin/underperforming roles and suggesting statistically matched targets.
- **Persistent SQLite Watchlist, Multi-Player Radar Comparison (up to 4), Live Transfermarkt Financial Valuation, Career Peak & Rolling Form Curves, 7-Section Scouting Reports, Deep-Link URLs, and 1-Click `1200×675` PNG Card Export.**

---

## Architecture

```mermaid
flowchart LR
    SB["StatsBomb Open Data\n(GitHub Raw JSON)"] --> ING["Ingestion & Validation\nPipeline"]
    TM["Transfermarkt\n(Live Fees & Market Values)"] --> ING
    US["Understat Provider\n(Maintenance-Aware)"] --> ING
    ING --> DB[("SQLite (WAL)\nPostgreSQL-Ready\nSQLAlchemy 2.0")]
    DB --> ENG["Deterministic Analytics Engines\n• Expectations & Percentiles\n• PAdj & Game-State Splits\n• xT 12×8, Pass Sonar, Match Story\n• K-Means, Cosine Sim, Best XI\n• Financial & Form/Peak"]
    ENG --> API["FastAPI REST API\n(/api/*)"]
    API --> UI["React 19 + TypeScript\nVite + Tailwind CSS v4\nAdaptive Broadcast Themes"]
```

---

## Quickstart

### Prerequisites
- **Python 3.12+** with [`uv`](https://docs.astral.sh/uv/)
- **Node.js 20+** with `npm`

### 1. Backend Setup & Data Seeding
```bash
cd backend
uv sync

# Seed a fast 3-competition starter dataset (~30 seconds)
uv run python scripts/seed_database.py --quick

# Or seed the full 23-season / 9-competition dataset (~2-3 minutes)
uv run python scripts/seed_database.py

# Start the FastAPI server (http://127.0.0.1:8000)
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### 2. Frontend Setup
```bash
cd frontend
npm install
npm run dev
```
Open **`http://127.0.0.1:5173`** in your browser. Press **`⌘K`** (or **`/`**) anywhere to open the global Command Palette across all `3,246` players.

### 3. Running Tests & Production Build
```bash
# Backend test suite (15 tests covering pipeline, validation, ML, xT, PAdj & game states)
cd backend && uv run pytest -v

# Frontend TypeScript check & code-split Vite bundle
cd frontend && npm run build
```

---

## Key API Endpoints

| Endpoint | Description |
| --- | --- |
| `GET /api/competitions` | Grouped list of synced leagues & tournaments |
| `GET /api/players/search` | Search & filter players by name, position, and competition |
| `GET /api/players/{id}/seasons/{year}/dashboard` | Position-specific KPIs, league ranking, provenance & unavailable metrics |
| `GET /api/players/{id}/seasons/{year}/shots` | Exact-coordinate shots with outcome/half/venue/match filters |
| `GET /api/players/{id}/seasons/{year}/heatmap` | Gaussian KDE shot density surface (`frequency` / `goals` / `xg`) |
| `GET /api/players/{id}/seasons/{year}/tactical` | 12-sector Pass Sonar, 5-Lane footprint, `12×8` `xT` grid & Chance Vectors |
| `GET /api/players/{id}/seasons/{year}/context` | Per-match `PAdj` defensive metrics & `Drawing`/`Leading`/`Trailing` splits |
| `GET /api/players/{id}/seasons/{year}/expectations` | Positional peer percentiles, radar data & over/underperformance verdict |
| `GET /api/players/{id}/financial` & `POST .../sync` | Live Transfermarkt transfer fees, market value curve & sporting vs financial ROI |
| `GET /api/players/{id}/form-peak` | Rolling match form index, career peak stretches & multi-season timeline |
| `GET /api/matches/{match_id}/story` | Cumulative xG race, dual-team shotmap, team passing networks & top performers |
| `GET /api/best-xi` | Optimal Best XI (`4-3-3` / `4-2-3-1` / `3-4-2-1`) per competition |
| `GET /api/scouting/recommend` & `/api/analytics/scatter` | K-Means archetypes, suitability ranking & 2D Moneyball scatter quadrants |
| `GET /api/players/{id}/similar` | Cosine similarity lookalike matcher |
| `GET /api/teams` & `GET /api/teams/{id}/analysis` | 8-position squad depth matrix & automated recruitment gap targets |
| `GET/POST/DELETE /api/watchlist` | Persistent SQLite scouting shortlist with custom tags & notes |

---

## Data Integrity & Attribution

- **Zero Fabricated Metrics:** Every statistic is computed deterministically from verified provider records. Missing metrics (such as true Post-Shot xG `PSxG` for goalkeepers in StatsBomb Open Data) are explicitly disclosed in `unavailable_metrics` rather than approximated.
- **StatsBomb Open Data Attribution:** Match event and shot data sourced from [StatsBomb Open Data](https://github.com/statsbomb/open-data) in accordance with the StatsBomb Open Data User Agreement.
- See [METHODOLOGY.md](METHODOLOGY.md) for complete mathematical formulas, coordinate normalization rules, and statistical caveats.
- See [backend/README.md](backend/README.md) and [frontend/README.md](frontend/README.md) for module-level guides.
