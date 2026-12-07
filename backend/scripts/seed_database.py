"""
Reproducible Database Seed Script for PitchScope.

Ingests verified event-stream match data directly from StatsBomb Open Data
(https://github.com/statsbomb/open-data) across the Top-5 European Leagues,
UEFA Champions League Finals, UEFA Euro 2024, FIFA World Cup 2018 & 2022,
and Copa America 2024.

Usage:
    uv --directory backend run python scripts/seed_database.py
    uv --directory backend run python scripts/seed_database.py --quick
"""

import argparse
import asyncio
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.database import SessionLocal, init_db
from app.services.ingestion import IngestionService

# (competition_id, season_id, max_matches, label)
CORE_COMPETITIONS: list[tuple[int, int, int | None, str]] = [
    # Top-5 European Leagues
    (9, 281, None, "1. Bundesliga 2023/24 (Bayer Leverkusen Unbeaten Season)"),
    (2, 27, 24, "Premier League 2015/16"),
    (11, 90, 24, "La Liga 2020/21"),
    (12, 27, 24, "Serie A 2015/16"),
    (7, 235, 24, "Ligue 1 2022/23"),
    # Major International Tournaments
    (55, 282, None, "UEFA Euro 2024 (Full Tournament)"),
    (43, 106, 28, "FIFA World Cup 2022"),
    (223, 282, None, "Copa America 2024 (Full Tournament)"),
    # UEFA Champions League Finals (2008/09 -> 2018/19)
    (16, 4, None, "UEFA Champions League 2018/19 Final"),
    (16, 1, None, "UEFA Champions League 2017/18 Final"),
    (16, 2, None, "UEFA Champions League 2016/17 Final"),
    (16, 27, None, "UEFA Champions League 2015/16 Final"),
    (16, 26, None, "UEFA Champions League 2014/15 Final"),
    (16, 25, None, "UEFA Champions League 2013/14 Final"),
    (16, 24, None, "UEFA Champions League 2012/13 Final"),
    (16, 23, None, "UEFA Champions League 2011/12 Final"),
    (16, 22, None, "UEFA Champions League 2010/11 Final"),
    (16, 21, None, "UEFA Champions League 2009/10 Final"),
    (16, 41, None, "UEFA Champions League 2008/09 Final"),
]

HISTORICAL_ERAS: list[tuple[int, int, int | None, str]] = [
    (2, 44, 16, "Premier League 2003/04 (Arsenal Invincibles)"),
    (11, 26, 16, "La Liga 2014/15 (MSN Era)"),
    (11, 4, 16, "La Liga 2018/19 (Peak Messi)"),
    (43, 3, 16, "FIFA World Cup 2018"),
]


async def seed(*, quick: bool = False) -> None:
    init_db()
    targets = CORE_COMPETITIONS[:3] if quick else (CORE_COMPETITIONS + HISTORICAL_ERAS)
    print(f"Seeding PitchScope database ({len(targets)} competition seasons)...")
    for comp_id, season_id, max_m, label in targets:
        with SessionLocal() as db:
            svc = IngestionService(db)
            try:
                res = await svc.sync_statsbomb_competition(
                    comp_id,
                    season_id,
                    max_matches=max_m,
                    force=False,
                )
                print(
                    f"[OK] {label} -> records={res.get('records_ingested')}, "
                    f"valid={res.get('validation_passed')}"
                )
            except Exception as exc:
                print(f"[ERR] {label}: {exc}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Seed PitchScope SQLite database from StatsBomb Open Data.")
    parser.add_argument(
        "--quick",
        action="store_true",
        help="Sync a fast 3-competition starter subset instead of all 23 seasons.",
    )
    args = parser.parse_args()
    asyncio.run(seed(quick=args.quick))
