from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, model_validator

from .auth import Member, Visitor, text
from .db import db, object_id
from .errors import ApiError
from .recommend import recommend
from .spotify import import_track
from .tracks import find_track, public_track, public_tracks, shared_company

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


def card(playlist: dict, user: dict | None) -> dict:
    return {
        "id": str(playlist["_id"]), "name": playlist["name"], "description": playlist["description"],
        "shared": playlist["shared"], "ownerName": playlist["ownerName"],
        "mine": bool(user) and playlist["owner"] == user["_id"], "count": len(playlist["tracks"]),
    }


async def visible(playlist_id: str, user: Visitor) -> dict:
    """Someone else's private playlist looks exactly like one that does not exist."""
    playlist = await db.playlists.find_one({"_id": object_id(playlist_id)})
    if not playlist or not (playlist["shared"] or (user and playlist["owner"] == user["_id"])):
        raise ApiError(404, "We could not find that playlist")
    return playlist


async def owned(user: Member, playlist: Annotated[dict, Depends(visible)]) -> dict:
    if playlist["owner"] != user["_id"]:
        raise ApiError(403, "Only the owner can change this playlist")
    return playlist


Visible = Annotated[dict, Depends(visible)]
Owned = Annotated[dict, Depends(owned)]


async def update(playlist: dict, change: dict, **where):
    change.setdefault("$set", {})["updatedAt"] = datetime.now(UTC)
    return await db.playlists.update_one({"_id": playlist["_id"], **where}, change)


@router.get("")
async def lists(user: Visitor):
    mine = await db.playlists.find({"owner": user["_id"]}).sort("createdAt", -1).to_list() if user else []
    others = {"shared": True, **({"owner": {"$ne": user["_id"]}} if user else {})}
    shared = await db.playlists.find(others).sort("updatedAt", -1).limit(12).to_list()
    return {"mine": [card(p, user) for p in mine], "shared": [card(p, user) for p in shared]}


@router.post("", status_code=201)
async def create(body: NewPlaylist, user: Member):
    now = datetime.now(UTC)
    playlist = {**body.model_dump(), "owner": user["_id"], "ownerName": user["name"], "tracks": [], "createdAt": now, "updatedAt": now}
    await db.playlists.insert_one(playlist)
    return {"playlist": card(playlist, user)}


@router.get("/{playlist_id}")
async def details(playlist: Visible, user: Visitor):
    suggestions = []
    if user and playlist["owner"] == user["_id"]:
        library = await db.tracks.find({"source": "library"}).to_list()
        picks = recommend(library, dict.fromkeys(playlist["tracks"], 1), await shared_company(), 4)
        suggestions = [public_track(track) for track, _ in picks]
    return {
        "playlist": {**card(playlist, user), "tracks": await public_tracks(playlist["tracks"])},
        "suggestions": suggestions,
    }


@router.patch("/{playlist_id}")
async def edit(body: PlaylistChanges, playlist: Owned, user: Member):
    changes = body.model_dump(exclude_none=True)
    await update(playlist, {"$set": changes})
    return {"playlist": card({**playlist, **changes}, user)}


@router.delete("/{playlist_id}", status_code=204)
async def delete(playlist: Owned):
    await db.playlists.delete_one({"_id": playlist["_id"]})


@router.post("/{playlist_id}/tracks", status_code=204)
async def add(body: AddBody, playlist: Owned):
    track = await (find_track(body.track) if body.track else import_track(body.spotifyId))
    has_room = {f"tracks.{MAX_TRACKS - 1}": {"$exists": False}}
    added = await update(playlist, {"$push": {"tracks": track["_id"]}}, tracks={"$ne": track["_id"]}, **has_room)
    if not added.matched_count:
        full = len(playlist["tracks"]) >= MAX_TRACKS
        raise ApiError(409, "This playlist is full" if full else f"{track['title']} is already in {playlist['name']}")


@router.delete("/{playlist_id}/tracks/{track_id}", status_code=204)
async def remove(track_id: str, playlist: Owned):
    await update(playlist, {"$pull": {"tracks": object_id(track_id)}})


@router.put("/{playlist_id}/order", status_code=204)
async def reorder(body: OrderBody, playlist: Owned):
    """The new order must hold exactly the same tracks, and it is only applied if the
    list has not changed meanwhile, so reordering can never lose a track."""
    current = {str(track): track for track in playlist["tracks"]}
    if sorted(body.tracks) == sorted(current):
        saved = await update(playlist, {"$set": {"tracks": [current[t] for t in body.tracks]}}, tracks=playlist["tracks"])
        if saved.matched_count:
            return
    raise ApiError(409, "This playlist changed somewhere else. Reload and try again.")
