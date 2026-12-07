"""
Batch-sync representative real matches from all remaining Top-5 European Leagues
and major international tournaments via StatsBomb Open Data so every league and
tournament theme has rich, verified players, shots, and spatial events.
"""

import asyncio
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.database import SessionLocal, init_db
from app.services.ingestion import IngestionService

COMPETITIONS = [
    # (comp_id, season_id, max_matches, label)
    (2, 27, 24, "Premier League 2015/2016"),
    (11, 90, 24, "La Liga 2020/2021"),
    (12, 27, 24, "Serie A 2015/2016"),
    (7, 235, 24, "Ligue 1 2022/2023"),
    (43, 106, 28, "FIFA World Cup 2022"),
    (223, 282, 32, "Copa America 2024"),
]


async def main() -> None:
    init_db()
    with SessionLocal() as db:
        service = IngestionService(db)
        for comp_id, season_id, max_matches, label in COMPETITIONS:
            print(f"Syncing {label} (comp={comp_id}, season={season_id}, max={max_matches})...")
            try:
                res = await service.sync_statsbomb_competition(
                    comp_id, season_id, max_matches=max_matches, force=False
                )
                print(
                    f"  OK {label}: cached={res['cached']}, matches={res.get('matches_ingested')}, "
                    f"players={res.get('players_ingested')}, shots={res.get('shots_ingested')}"
                )
            except Exception as exc:
                print(f"  WARN {label}: {exc}")


if __name__ == "__main__":
    asyncio.run(main())
