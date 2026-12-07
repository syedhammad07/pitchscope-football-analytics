# Football Player Analytics, Performance Evaluation & Scouting Platform

A modular, position-aware football analytics and scouting platform built around transparent data provenance, deterministic statistical calculations, interactive spatial visualisations, financial evaluation, form/career-peak tracking, and evidence-grounded AI interpretation.

## Architecture

- **Backend (`backend/`)**: Python 3.12 (`uv`), FastAPI, SQLAlchemy 2.0 (SQLite WAL locally, PostgreSQL-ready), Pydantic v2, Pandas, NumPy, SciPy, HTTPX.
- **Frontend (`frontend/`)**: React, TypeScript, Vite, Tailwind CSS, Recharts, custom SVG football pitch & KDE heatmap renderer *(Phase 3+)*.
- **Data Providers (`backend/app/providers/`)**: Modular `BaseDataProvider` architecture starting with **Understat** (Phase 2), expanding to **FotMob**, **Transfermarkt**, and **StatsBomb Open Data** (Phases 4 & 6).

## Development Setup (Backend)

```powershell
cd backend
uv sync
uv run uvicorn app.main:app --reload
```

## Validation & Tests

```powershell
cd backend
uv run pytest
uv run python scripts/verify_understat_pipeline.py --league EPL --season 2025 --player "Erling Haaland"
```
