"""
Live Understat Pipeline Verification Script (Phase 2)

Fetches real league & player data from Understat, persists to SQLite, runs automated
Section 21 validation checks, verifies local caching, and checks coordinate orientation.

Usage:
    uv run python scripts/verify_understat_pipeline.py --league EPL --season 2025 --player "Erling Haaland"
"""

import argparse
import asyncio
import json
import sys
from pathlib import Path

# Allow running directly via `uv run python scripts/verify_understat_pipeline.py`
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import select

from app.analytics.kde import compute_shooting_heatmap
from app.core.database import SessionLocal, init_db
from app.models.entities import Player, Shot
from app.providers.base import normalize_name
from app.services.ingestion import IngestionService


async def run(league: str, season: int, player_query: str, force: bool) -> None:
    init_db()
    with SessionLocal() as db:
        service = IngestionService(db)

        print(f"1. Syncing league {league} season {season}/{str(season + 1)[-2:]} ...")
        league_res = await service.sync_understat_league(league, season, force=force)
        print("   League sync result:", json.dumps(league_res, indent=2))

        norm_q = normalize_name(player_query)
        matches = db.execute(
            select(Player).where(Player.normalized_name.contains(norm_q)).limit(5)
        ).scalars().all()
        if not matches:
            print(f"ERROR: No player matching '{player_query}' found in {league} {season}.")
            sys.exit(1)

        target = matches[0]
        print(f"\n2. Resolved player: {target.full_name} (internal id={target.id}, pos={target.primary_position})")

        print("3. Syncing full Understat player history, matches, and shot coordinates...")
        player_res = await service.sync_understat_player(player_id=target.id, force=force)
        print(
            "   Player sync summary:",
            json.dumps(
                {
                    "cached": player_res["cached"],
                    "records_ingested": player_res["records_ingested"],
                    "validation_passed": player_res["validation_passed"],
                    "last_updated": player_res["last_updated"],
                    "seasons_validated": list((player_res.get("validation_summary") or {}).keys()),
                },
                indent=2,
            ),
        )

        season_val = (player_res.get("validation_summary") or {}).get(str(season))
        if season_val:
            print(f"\n4. Validation Audit for {target.full_name} ({season}/{str(season + 1)[-2:]}):")
            print("   Metrics audited:", json.dumps(season_val["metrics_audited"], indent=2))
            for chk in season_val["checks"]:
                status = "PASS" if chk["passed"] else f"FAIL ({chk['severity'].upper()})"
                print(f"   - [{status}] {chk['name']}: {chk['message']}")

        # Verify cache hit on immediate second call
        cached_res = await service.sync_understat_player(player_id=target.id, force=False)
        print(f"\n5. Cache verification (2nd call): cached={cached_res['cached']}")

        # Verify KDE shooting heatmap over real shot coordinates
        shots = db.execute(
            select(Shot).where(Shot.player_id == target.id, Shot.season_year == season)
        ).scalars().all()
        if shots:
            avg_raw_x = sum(s.raw_x for s in shots) / len(shots)
            avg_raw_y = sum(s.raw_y for s in shots) / len(shots)
            print(
                f"\n6. Real Shot Coordinates ({len(shots)} shots): "
                f"mean raw_X={avg_raw_x:.4f}, mean raw_Y={avg_raw_y:.4f}"
            )
            print(
                f"   Sample shot: min={shots[0].minute}, vs {shots[0].opponent} ({shots[0].venue}), "
                f"raw=({shots[0].raw_x:.3f}, {shots[0].raw_y:.3f}) -> "
                f"norm=({shots[0].norm_x:.2f}m, {shots[0].norm_y:.2f}m), "
                f"xG={shots[0].xg:.3f}, outcome={shots[0].outcome}"
            )
            hm = compute_shooting_heatmap(
                [{"norm_x": s.norm_x, "norm_y": s.norm_y, "xg": s.xg, "outcome": s.outcome} for s in shots],
                mode="xg",
            )
            print("   xG Shooting Heatmap summary:", json.dumps(hm["spatial_summary"], indent=2))


def main() -> None:
    parser = argparse.ArgumentParser(description="Verify live Understat data pipeline.")
    parser.add_argument("--league", default="EPL")
    parser.add_argument("--season", type=int, default=2025)
    parser.add_argument("--player", default="Erling Haaland")
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()
    asyncio.run(run(args.league, args.season, args.player, args.force))


if __name__ == "__main__":
    main()
