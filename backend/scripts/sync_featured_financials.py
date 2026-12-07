import asyncio
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from sqlalchemy import select

from app.core.database import SessionLocal, init_db
from app.models.entities import Player
from app.providers.base import normalize_name
from app.services.ingestion import IngestionService

TARGETS = [
    "Florian Wirtz",
    "Grimaldo",
    "Granit Xhaka",
    "Jonathan Tah",
    "Victor Boniface",
    "Hradecky",
    "Lamine Yamal",
]


async def main() -> None:
    init_db()
    with SessionLocal() as db:
        service = IngestionService(db)
        for q in TARGETS:
            p = db.execute(
                select(Player).where(Player.normalized_name.contains(normalize_name(q))).limit(1)
            ).scalar_one_or_none()
            if not p:
                print(f"SKIP: '{q}' not found")
                continue
            try:
                res = await service.sync_transfermarkt_player(p.id)
                print(f"SYNCED {p.full_name}: {res}")
            except Exception as exc:
                print(f"WARN {p.full_name}: {exc}")


if __name__ == "__main__":
    asyncio.run(main())
