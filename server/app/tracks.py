from collections import defaultdict
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Query, Request
from pydantic import BaseModel
from sqlalchemy import delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from .auth import Member
from .db import Db, parse_id
from .errors import ApiError
from .limits import Limiter
from .models import Like, Play, Playlist, PlaylistTrack, Track
from .recommend import company_of, recommend
from .spotify import search_spotify
from .users import liked_ids

router = APIRouter(tags=["music"])
searches = Limiter(30, 60, "That is a lot of searching. Wait a minute.")
PUBLIC = ("source", "key", "title", "artist", "genre", "moods", "bpm", "duration", "peaks", "colors", "image")
SEARCHED = (Track.title, Track.artist, Track.genre, func.array_to_string(Track.moods, ","))


class PlayBody(BaseModel):
    track: str


def public_track(track: Track) -> dict:
    shown = {"id": str(track.id), **{name: value for name in PUBLIC if (value := getattr(track, name)) is not None}}
    if track.source == "library":
        return {**shown, "audio": f"/media/audio/{track.key}.mp3"}
    return {**shown, "spotifyId": track.key.removeprefix("spotify:")}


async def find_track(db: AsyncSession, track_id: str) -> Track:
    track = await db.get(Track, parse_id(track_id))
    if not track:
        raise ApiError(404, "We could not find that track")
    return track


async def library_tracks(db: AsyncSession) -> list[Track]:
    return list(await db.scalars(select(Track).where(Track.source == "library")))


async def public_tracks(db: AsyncSession, ids: list[UUID]) -> list[dict]:
    """These tracks, in this order."""
    found = {t.id: t for t in await db.scalars(select(Track).where(Track.id.in_(ids)))}
    return [public_track(found[i]) for i in ids]


async def shared_company(db: AsyncSession):
    """How often tracks sit together in the 2000 most recently changed shared playlists."""
    recent = select(Playlist.id).where(Playlist.shared).order_by(Playlist.updated_at.desc()).limit(2000)
    lists = defaultdict(list)
    for playlist, track in await db.execute(
        select(PlaylistTrack.playlist_id, PlaylistTrack.track_id).where(PlaylistTrack.playlist_id.in_(recent))
    ):
        lists[playlist].append(track)
    return company_of(list(lists.values()))


@router.get("/tracks")
async def library(
    db: Db, q: Annotated[str, Query(max_length=80)] = "", genre: Annotated[str, Query(max_length=30)] = "",
):
    found = select(Track).where(Track.source == "library").order_by(Track.plays.desc(), Track.title)
    if genre:
        found = found.where(Track.genre == genre)
    # Every word has to match somewhere, so "vector night" narrows the search.
    for word in q.split():
        found = found.where(or_(*(column.icontains(word, autoescape=True) for column in SEARCHED)))
    return {"tracks": [public_track(t) for t in await db.scalars(found)]}


@router.get("/genres")
async def genres(db: Db):
    names = select(Track.genre).where(Track.source == "library").distinct().order_by(Track.genre)
    return {"genres": list(await db.scalars(names))}


@router.get("/spotify/search")
async def spotify(q: Annotated[str, Query(min_length=1, max_length=80)], request: Request, _: Member):
    searches.check(request)
    searches.hit(request)
    return {"tracks": await search_spotify(q)}


@router.get("/me/home")
async def home(user: Member, db: Db):
    plays = list(await db.scalars(
        select(Play.track_id).where(Play.user_id == user.id).order_by(Play.created_at.desc()).limit(100)
    ))
    in_playlists = await db.scalars(select(PlaylistTrack.track_id).join(Playlist).where(Playlist.owner_id == user.id))
    seeds: dict = defaultdict(float)
    for track in await liked_ids(db, user):
        seeds[track] += 1
    for track in in_playlists:
        seeds[track] += 0.6
    for i, track in enumerate(plays):
        seeds[track] += 0.25 * 0.95**i  # recent plays count most
    picks = recommend(await library_tracks(db), dict(seeds), await shared_company(db))
    return {
        "recommended": [{**public_track(track), "because": because} for track, because in picks],
        "recent": await public_tracks(db, list(dict.fromkeys(plays))[:6]),
    }


@router.get("/me/likes")
async def likes(user: Member, db: Db):
    return {"tracks": await public_tracks(db, await liked_ids(db, user))}


@router.put("/me/likes/{track_id}", status_code=204)
async def like(track_id: str, user: Member, db: Db):
    track = await find_track(db, track_id)
    await db.execute(insert(Like).values(user_id=user.id, track_id=track.id).on_conflict_do_nothing())
    await db.commit()


@router.delete("/me/likes/{track_id}", status_code=204)
async def unlike(track_id: str, user: Member, db: Db):
    await db.execute(delete(Like).where(Like.user_id == user.id, Like.track_id == parse_id(track_id)))
    await db.commit()


@router.post("/me/plays", status_code=204)
async def played(body: PlayBody, user: Member, db: Db):
    track = await find_track(db, body.track)
    db.add(Play(user_id=user.id, track_id=track.id))
    await db.execute(update(Track).where(Track.id == track.id).values(plays=Track.plays + 1))
    await db.commit()
