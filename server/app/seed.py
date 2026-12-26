"""Adds the music library: python -m app.seed"""
import asyncio

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from .auth import hash_password
from .catalogue import LIBRARY, STARTER_PLAYLISTS
from .config import config
from .db import database
from .models import Playlist, PlaylistTrack, Track, User

HOUSE = "house@spotify-remix.invalid"


async def seed(db: AsyncSession):
    """Adds missing tracks, and the house playlists the first time. Safe to run again."""
    await db.execute(insert(Track).values(LIBRARY).on_conflict_do_nothing())
    ids = {t.key: t.id for t in await db.scalars(select(Track).where(Track.source == "library"))}
    # The house account has no password, so nobody can sign in to it.
    house = await db.scalar(insert(User).values(name="House", email=HOUSE).on_conflict_do_nothing().returning(User.id))
    if house:
        for name, description, keys in STARTER_PLAYLISTS:
            entries = [PlaylistTrack(track_id=ids[key], position=i) for i, key in enumerate(keys)]
            db.add(Playlist(owner_id=house, name=name, description=description, shared=True, entries=entries))
    if config.demo:
        demo = {"name": "Demo", "email": "demo@example.com", "password_hash": hash_password("demo-password")}
        await db.execute(insert(User).values(**demo).on_conflict_do_nothing())
    await db.commit()


async def seed_if_empty():
    async with database.session() as db:
        if not await db.scalar(select(func.count()).select_from(Track)):
            await seed(db)


async def main():
    database.connect(config.database_url)
    await database.migrate()
    async with database.session() as db:
        await seed(db)
        print(f"Library ready: {await db.scalar(select(func.count()).select_from(Track))} tracks")
    await database.close()


if __name__ == "__main__":
    asyncio.run(main())
