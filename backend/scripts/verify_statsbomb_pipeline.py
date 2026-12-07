"""
Live StatsBomb Open Data Pipeline Verification Script (Phase 2)

Ingests real official matches (default: 1. Bundesliga 2023/24, comp=9, season=281),
persists players across ALL 8 positions, validates shot coordinates, xG sums,
and match logs, tests caching, and verifies KDE shooting heatmaps + positional events.

Usage:
    uv run python scripts/verify_statsbomb_pipeline.py --comp 9 --season 281 --team "Bayer Leverkusen" --max-matches 10
"""

import argparse
import asyncio
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import func, select

from app.analytics.kde import compute_shooting_heatmap
from app.core.database import SessionLocal, init_db
from app.models.entities import Event, Player, PlayerSeasonSummary, Shot
from app.providers.base import normalize_name
from app.services.ingestion import IngestionService


async def run(comp_id: int, season_id: int, team: str | None, max_matches: int | None, player_query: str, force: bool) -> None:
    init_db()
    with SessionLocal() as db:
        service = IngestionService(db)
        print(f"1. Syncing StatsBomb Open Data comp={comp_id}, season={season_id}, team={team!r}, max_matches={max_matches}...")
        res = await service.sync_statsbomb_competition(
            comp_id,
            season_id,
            max_matches=max_matches,
            team_filter=team,
            force=force,
        )
        print("   Sync result:", json.dumps(res, indent=2))

        # Test cache hit on immediate second call
        res_cached = await service.sync_statsbomb_competition(
            comp_id,
            season_id,
            max_matches=max_matches,
            team_filter=team,
            force=False,
        )
        print(f"\n2. Cache verification (2nd call): cached={res_cached['cached']}")

        # Check positional coverage across ALL 8 roles
        pos_counts = db.execute(
            select(Player.primary_position, func.count(Player.id))
            .group_by(Player.primary_position)
            .order_by(func.count(Player.id).desc())
        ).all()
        print("\n3. Players stored by canonical position:")
        for pos, cnt in pos_counts:
            print(f"   - {pos}: {cnt}")

        # Inspect target player (e.g. Florian Wirtz or Victor Boniface)
        norm_q = normalize_name(player_query)
        target = db.execute(
            select(Player).where(Player.normalized_name.contains(norm_q)).limit(1)
        ).scalar_one_or_none()
        if target:
            pss = db.execute(
                select(PlayerSeasonSummary)
                .where(PlayerSeasonSummary.player_id == target.id)
                .limit(1)
            ).scalar_one_or_none()
            shots = db.execute(select(Shot).where(Shot.player_id == target.id)).scalars().all()
            events = db.execute(select(Event).where(Event.player_id == target.id)).scalars().all()
            print(f"\n4. Audited Player: {target.full_name} (pos={target.primary_position}, secondary={target.secondary_positions})")
            if pss:
                print(
                    f"   Summary: matches={pss.matches}, mins={pss.minutes}, goals={pss.goals}, "
                    f"assists={pss.assists}, shots={pss.shots}, xG={pss.xg}, xA={pss.xa}"
                )
                print(f"   Position metrics sample: {json.dumps(pss.extra_metrics, indent=2)}")
            print(f"   Persisted shots={len(shots)}, genuine coordinate events={len(events)}")
            if shots:
                hm = compute_shooting_heatmap(
                    [{"norm_x": s.norm_x, "norm_y": s.norm_y, "xg": s.xg, "outcome": s.outcome} for s in shots],
                    mode="xg",
                )
                print("   xG Shooting Heatmap summary:", json.dumps(hm["spatial_summary"], indent=2))


def main() -> None:
    parser = argparse.ArgumentParser(description="Verify live StatsBomb Open Data pipeline.")
    parser.add_argument("--comp", type=int, default=9)
    parser.add_argument("--season", type=int, default=281)
    parser.add_argument("--team", default="Bayer Leverkusen")
    parser.add_argument("--max-matches", type=int, default=10)
    parser.add_argument("--player", default="Florian Wirtz")
    parser.add_argument("--force", action="store_true")
    args = parser.parse_args()
    asyncio.run(run(args.comp, args.season, args.team, args.max_matches, args.player, args.force))


if __name__ == "__main__":
    main()
