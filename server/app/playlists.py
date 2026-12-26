from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import delete as sql_delete
from sqlalchemy import select

from .auth import Member, Visitor, text
from .db import Db, now, parse_id
from .errors import ApiError
from .models import Playlist, PlaylistTrack, User
from .recommend import recommend
from .spotify import import_track
from .tracks import find_track, library_tracks, public_track, public_tracks, shared_company

router = APIRouter(prefix="/playlists", tags=["playlists"])
MAX_TRACKS = 500
Name = text(1, 80, "Give the playlist a name")
Description = text(0, 300, "")


class NewPlaylist(BaseModel):
    name: Name
    description: Description = ""
    shared: Annotated[bool, Field(strict=True)] = False


class PlaylistChanges(BaseModel):
    name: Name | None = None
    description: Description | None = None
    shared: Annotated[bool, Field(strict=True)] | None = None


class AddBody(BaseModel):
    track: str | None = None
    spotifyId: Annotated[str, Field(pattern=r"^[A-Za-z0-9]{22}$")] | None = None

    @model_validator(mode="after")
    def exactly_one(self):
        if (self.track is None) == (self.spotifyId is None):
            raise ValueError("Choose one track to add")
        return self


class OrderBody(BaseModel):
    tracks: Annotated[list[str], Field(max_length=MAX_TRACKS)]


def card(playlist: Playlist, user: User | None) -> dict:
    return {
        "id": str(playlist.id), "name": playlist.name, "description": playlist.description, "shared": playlist.shared,
        "ownerName": playlist.owner.name, "mine": bool(user) and playlist.owner_id == user.id, "count": len(playlist.entries),
    }


async def visible(playlist_id: str, user: Visitor, db: Db) -> Playlist:
    """Someone else's private playlist looks exactly like one that does not exist."""
    playlist = await db.get(Playlist, parse_id(playlist_id))
    if not playlist or not (playlist.shared or (user and playlist.owner_id == user.id)):
        raise ApiError(404, "We could not find that playlist")
    return playlist


async def owned(user: Member, playlist: Annotated[Playlist, Depends(visible)], db: Db) -> Playlist:
    """For changes. Locking the playlist makes edits from two tabs take turns."""
    if playlist.owner_id != user.id:
        raise ApiError(403, "Only the owner can change this playlist")
    query = select(Playlist).where(Playlist.id == playlist.id).with_for_update(of=Playlist)
    locked = await db.scalar(query.execution_options(populate_existing=True))
    if not locked:
        raise ApiError(404, "We could not find that playlist")
    locked.updated_at = now()
    return locked


Visible = Annotated[Playlist, Depends(visible)]
Owned = Annotated[Playlist, Depends(owned)]


@router.get("")
async def lists(user: Visitor, db: Db):
    mine = []
    shared = select(Playlist).where(Playlist.shared).order_by(Playlist.updated_at.desc()).limit(12)
    if user:
        mine = await db.scalars(select(Playlist).where(Playlist.owner_id == user.id).order_by(Playlist.created_at.desc()))
        shared = shared.where(Playlist.owner_id != user.id)
    return {"mine": [card(p, user) for p in mine], "shared": [card(p, user) for p in await db.scalars(shared)]}


@router.post("", status_code=201)
async def create(body: NewPlaylist, user: Member, db: Db):
    playlist = Playlist(**body.model_dump(), owner=user, entries=[])
    db.add(playlist)
    await db.commit()
    return {"playlist": card(playlist, user)}


@router.get("/{playlist_id}")
async def details(playlist: Visible, user: Visitor, db: Db):
    ids = [entry.track_id for entry in playlist.entries]
    suggestions = []
    if user and playlist.owner_id == user.id:
        picks = recommend(await library_tracks(db), dict.fromkeys(ids, 1), await shared_company(db), 4)
        suggestions = [public_track(track) for track, _ in picks]
    return {"playlist": {**card(playlist, user), "tracks": await public_tracks(db, ids)}, "suggestions": suggestions}


@router.patch("/{playlist_id}")
async def edit(body: PlaylistChanges, playlist: Owned, user: Member, db: Db):
    for name, value in body.model_dump(exclude_none=True).items():
        setattr(playlist, name, value)
    await db.commit()
    return {"playlist": card(playlist, user)}


@router.delete("/{playlist_id}", status_code=204)
async def delete(playlist: Owned, db: Db):
    await db.execute(sql_delete(Playlist).where(Playlist.id == playlist.id))
    await db.commit()


@router.post("/{playlist_id}/tracks", status_code=204)
async def add(body: AddBody, playlist: Owned, db: Db):
    track = await (find_track(db, body.track) if body.track else import_track(db, body.spotifyId))
    if len(playlist.entries) >= MAX_TRACKS:
        raise ApiError(409, "This playlist is full")
    if track.id in [entry.track_id for entry in playlist.entries]:
        raise ApiError(409, f"{track.title} is already in {playlist.name}")
    last = playlist.entries[-1].position if playlist.entries else -1
    db.add(PlaylistTrack(playlist_id=playlist.id, track_id=track.id, position=last + 1))
    await db.commit()


@router.delete("/{playlist_id}/tracks/{track_id}", status_code=204)
async def remove(track_id: str, playlist: Owned, db: Db):
    entry = PlaylistTrack.playlist_id == playlist.id, PlaylistTrack.track_id == parse_id(track_id)
    await db.execute(sql_delete(PlaylistTrack).where(*entry))
    await db.commit()


@router.put("/{playlist_id}/order", status_code=204)
async def reorder(body: OrderBody, playlist: Owned, db: Db):
    """The new order must hold exactly the tracks that are in the list right now, so reordering can never lose one."""
    entries = {str(entry.track_id): entry for entry in playlist.entries}
    if sorted(body.tracks) != sorted(entries):
        raise ApiError(409, "This playlist changed somewhere else. Reload and try again.")
    for position, track_id in enumerate(body.tracks):
        entries[track_id].position = position
    await db.commit()
