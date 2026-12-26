"""Adds the music library: python -m app.seed"""
import asyncio
from datetime import UTC, datetime

from pymongo import ReturnDocument, UpdateOne

from .auth import hash_password
from .catalogue import LIBRARY, STARTER_PLAYLISTS
from .config import config
from .db import db
from .users import new_user


async def seed():
    """Adds missing tracks and the house playlists. Safe to run again."""
    await db.tracks.bulk_write([UpdateOne({"key": t["key"]}, {"$setOnInsert": t}, upsert=True) for t in LIBRARY])
    # The house account has no password, so nobody can sign in to it.
    house = new_user("House", "house@spotify-remix.invalid")
    house = await db.users.find_one_and_update(
        {"email": house["email"]}, {"$setOnInsert": house}, upsert=True, return_document=ReturnDocument.AFTER,
    )
    ids = {t["key"]: t["_id"] async for t in db.tracks.find({"source": "library"}, {"key": 1})}
    for name, description, keys in STARTER_PLAYLISTS:
        now = datetime.now(UTC)
        playlist = {
            "description": description, "shared": True, "ownerName": house["name"],
            "tracks": [ids[key] for key in keys], "createdAt": now, "updatedAt": now,
        }
        await db.playlists.update_one({"owner": house["_id"], "name": name}, {"$setOnInsert": playlist}, upsert=True)
    if config.demo:
        user = new_user("Demo", "demo@example.com", passwordHash=hash_password("demo-password"))
        await db.users.update_one({"email": user["email"]}, {"$setOnInsert": user}, upsert=True)


async def main():
    db.connect(config.mongo_uri)
    await seed()
    print(f"Library ready: {await db.tracks.count_documents({})} tracks")
    await db.close()


if __name__ == "__main__":
    asyncio.run(main())
