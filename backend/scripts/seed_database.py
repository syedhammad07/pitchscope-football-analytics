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
    # Additional International & Continental Tournaments (no domestic/league cups)
    (1267, 107, 24, "African Cup of Nations 2023 (AFCON)"),
    (55, 43, 24, "UEFA Euro 2020"),
    (72, 107, 20, "FIFA Women's World Cup 2023"),
    (53, 315, 16, "UEFA Women's Euro 2025"),
    (53, 106, 12, "UEFA Women's Euro 2022"),
    (43, 3, 16, "FIFA World Cup 2018"),
    (43, 54, None, "FIFA World Cup 1986"),
    (43, 272, None, "FIFA World Cup 1970"),
    (16, 39, None, "UEFA Champions League 2006/07 Final"),
    (16, 37, None, "UEFA Champions League 2004/05 Final"),
    (16, 44, None, "UEFA Champions League 2003/04 Final"),
    (16, 76, None, "UEFA Champions League 1999/00 Final"),
    # Global & Women's Leagues
    (44, 107, 16, "Major League Soccer 2023 (MLS)"),
    (1238, 108, 16, "Indian Super League 2021/22 (ISL)"),
    (37, 281, 16, "FA Women's Super League 2023/24 (WSL)"),
    (182, 281, 16, "Liga F 2023/24"),
    (49, 107, 16, "NWSL 2023"),
    (135, 281, 14, "Frauen-Bundesliga 2023/24"),
    # Extra Top-5 League Seasons
    (2, 44, 16, "Premier League 2003/04 (Arsenal Invincibles)"),
    (9, 27, 16, "1. Bundesliga 2015/16"),
    (7, 108, 16, "Ligue 1 2021/22"),
    (11, 26, 16, "La Liga 2014/15 (MSN Era)"),
    (11, 27, 16, "La Liga 2015/16"),
    (11, 4, 16, "La Liga 2018/19 (Peak Messi)"),
    (11, 42, 16, "La Liga 2019/20"),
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
