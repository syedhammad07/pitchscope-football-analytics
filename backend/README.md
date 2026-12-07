# PitchScope Backend (FastAPI + SQLAlchemy 2.0)

Python 3.12 backend serving verified football telemetry, tactical engines, ML scouting models, and live data ingestion.

## Module Structure

```text
backend/
├── app/
│   ├── analytics/
│   │   ├── context_adjusted.py   # Per-match StatsBomb PAdj & Game-State Splits
│   │   ├── expectations.py       # Positional peer percentiles & over/underperformance
│   │   ├── financial.py          # Transfermarkt sporting vs financial ROI
│   │   ├── form_peak.py          # Rolling form index, career peak & timeline
│   │   ├── heatmap.py            # 2D Gaussian KDE shooting density engine
│   │   ├── metrics.py            # Deterministic per-90 & xG/shot helpers
│   │   ├── report.py             # 7-section evidence-grounded scouting reports
│   │   ├── scouting.py           # Multi-role transfer recommender
│   │   ├── scouting_ml.py        # K-Means archetypes, Silhouette & Cosine Similarity
│   │   ├── tactical.py           # Pass Sonar, 5-Lane, 12×8 xT, Match Story, Best XI, Scatter
│   │   └── team_analysis.py      # 8-position squad depth & recruitment gaps
│   ├── api/routes.py             # REST endpoints (/api/*)
│   ├── core/                     # Config & SQLite WAL / PostgreSQL DB session
│   ├── models/entities.py        # SQLAlchemy 2.0 ORM schema
│   ├── providers/                # StatsBomb Open Data, Transfermarkt, Understat
│   └── services/                 # Ingestion, caching & automated validation
├── scripts/seed_database.py      # Reproducible StatsBomb Open Data seeder
└── tests/                        # Pytest suite (15 tests)
```

## Commands

```bash
uv sync
uv run python scripts/seed_database.py --quick   # or omit --quick for full 23-season sync
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
uv run pytest -v
```
