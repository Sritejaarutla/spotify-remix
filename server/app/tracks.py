import re
from collections import defaultdict
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel

from .auth import Member
from .db import db, object_id
from .errors import ApiError
from .limits import Limiter
from .recommend import company_of, recommend
from .spotify import search_spotify

router = APIRouter(tags=["music"])
searches = Limiter(30, 60, "That is a lot of searching. Wait a minute.")
PUBLIC = ("source", "key", "title", "artist", "genre", "moods", "bpm", "duration", "peaks", "colors", "image")


class PlayBody(BaseModel):
    track: str


def public_track(track: dict) -> dict:
    shown = {"id": str(track["_id"]), **{key: track[key] for key in PUBLIC if track.get(key) is not None}}
    if track["source"] == "library":
        return {**shown, "audio": f"/media/audio/{track['key']}.mp3"}
    return {**shown, "spotifyId": track["key"].removeprefix("spotify:")}


async def find_track(track_id: str) -> dict:
    track = await db.tracks.find_one({"_id": object_id(track_id)})
    if not track:
        raise ApiError(404, "We could not find that track")
    return track


async def public_tracks(ids: list) -> list[dict]:
    """These tracks, in this order."""
    found = {t["_id"]: t async for t in db.tracks.find({"_id": {"$in": ids}})}
    return [public_track(found[i]) for i in ids if i in found]


async def shared_company():
    shared = db.playlists.find({"shared": True}, {"tracks": 1}).sort("updatedAt", -1).limit(2000)
    return company_of([p["tracks"] async for p in shared])


@router.get("/tracks")
async def library(q: Annotated[str, Query(max_length=80)] = "", genre: Annotated[str, Query(max_length=30)] = ""):
    match: dict = {"source": "library"}
    if genre:
        match["genre"] = genre
    if words := q.split():
        match["$and"] = [
            {"$or": [{field: {"$regex": re.escape(word), "$options": "i"}} for field in ("title", "artist", "genre", "moods")]}
            for word in words
        ]
    return {"tracks": [public_track(t) async for t in db.tracks.find(match).sort({"plays": -1, "title": 1})]}


@router.get("/genres")
async def genres():
    return {"genres": sorted(await db.tracks.distinct("genre", {"source": "library"}))}


@router.get("/spotify/search")
async def spotify(q: Annotated[str, Query(min_length=1, max_length=80)], request: Request, _: Member):
    searches.check(request)
    searches.hit(request)
    return {"tracks": await search_spotify(q)}


@router.get("/me/home")
async def home(user: Member):
    tracks = await db.tracks.find({"source": "library"}).to_list()
    plays = await db.plays.find({"user": user["_id"]}).sort("at", -1).limit(100).to_list()
    seeds: dict = defaultdict(float)
    for track in user["likes"]:
        seeds[track] += 1
    async for playlist in db.playlists.find({"owner": user["_id"]}, {"tracks": 1}):
        for track in playlist["tracks"]:
            seeds[track] += 0.6
    for i, play in enumerate(plays):
        seeds[play["track"]] += 0.25 * 0.95**i  # recent plays count most
    picks = recommend(tracks, dict(seeds), await shared_company())
    recent = list(dict.fromkeys(play["track"] for play in plays))[:6]
    return {
        "recommended": [{**public_track(track), "because": because} for track, because in picks],
        "recent": await public_tracks(recent),
    }


@router.get("/me/likes")
async def likes(user: Member):
    return {"tracks": await public_tracks(user["likes"][::-1])}


@router.put("/me/likes/{track_id}", status_code=204)
async def like(track_id: str, user: Member):
    track = await find_track(track_id)
    await db.users.update_one({"_id": user["_id"]}, {"$addToSet": {"likes": track["_id"]}})


@router.delete("/me/likes/{track_id}", status_code=204)
async def unlike(track_id: str, user: Member):
    await db.users.update_one({"_id": user["_id"]}, {"$pull": {"likes": object_id(track_id)}})


@router.post("/me/plays", status_code=204)
async def played(body: PlayBody, user: Member):
    track = await find_track(body.track)
    await db.plays.insert_one({"user": user["_id"], "track": track["_id"], "at": datetime.now(UTC)})
    await db.tracks.update_one({"_id": track["_id"]}, {"$inc": {"plays": 1}})
