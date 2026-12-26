"""Listening rooms. The host's player is the source of truth and everyone else
follows it. The server stores "position P at moment T", so a guest joining halfway
through a song can work out where the song is right now.

Rooms live in memory: running several server processes would need Socket.IO's
Redis manager and a shared store.
"""
import asyncio
import functools
import logging
import math
import secrets
import time
from dataclasses import dataclass, field
from http.cookies import CookieError, SimpleCookie

import socketio
from sqlalchemy import select
from socketio.exceptions import ConnectionRefusedError

from .auth import COOKIE, user_from_token
from .db import database, parse_id
from .errors import ApiError
from .models import Track
from .tracks import public_track

log = logging.getLogger("uvicorn.error")
LETTERS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"  # no look-alikes such as 0 and O
MAX_MEMBERS = 50
EMPTY_ROOM_SECONDS = 60  # lets a lone host refresh the page

# Browsers send cookies to any address. By default Socket.IO only accepts pages
# from this same site, which keeps other sites from joining in.
sio = socketio.AsyncServer(async_mode="asgi", max_http_buffer_size=10_000)


def now_ms() -> int:
    return round(time.time() * 1000)


@dataclass
class Room:
    code: str
    host: str
    members: dict[str, str] = field(default_factory=dict)  # connection id to name, longest here first
    track: dict | None = None
    playing: bool = False
    position: float = 0
    at: int = field(default_factory=now_ms)
    closing: asyncio.TimerHandle | None = None

    def view(self) -> dict:
        return {
            "code": self.code, "host": self.host, "track": self.track, "playing": self.playing,
            "position": self.position, "at": self.at,
            "members": [{"id": sid, "name": name} for sid, name in self.members.items()],
        }


rooms: dict[str, Room] = {}
where: dict[str, str] = {}  # connection id to room code


class RoomError(Exception):
    """Shown to the person as it is written."""


def on(event: str):
    """Registers a handler whose result, or error, goes back to the browser as the reply."""

    def register(handler):
        @functools.wraps(handler)
        async def answer(sid, *args):
            try:
                return {"ok": True, **(await handler(sid, *args) or {})}
            except RoomError as err:
                return {"error": str(err)}
            except Exception:
                log.exception("Room event %s", event)
                return {"error": "Something went wrong"}

        sio.on(event, answer)
        return handler

    return register


async def announce(room: Room):
    await sio.emit("room", room.view(), room=room.code)


async def step_out(sid: str):
    room = rooms.get(where.pop(sid, ""))
    if not room or not room.members.pop(sid, None):
        return
    await sio.leave_room(sid, room.code)
    if not room.members:
        if room.playing:
            room.position += (now_ms() - room.at) / 1000
        room.playing, room.at = False, now_ms()
        room.closing = asyncio.get_running_loop().call_later(EMPTY_ROOM_SECONDS, rooms.pop, room.code, None)
        return
    # Whoever has been there longest takes over, so the music keeps going.
    if room.host == sid:
        room.host = next(iter(room.members))
    await announce(room)


async def step_in(sid: str, room: Room) -> dict:
    if room.closing:
        room.closing.cancel()
        room.closing = None
    name = (await sio.get_session(sid))["name"]
    room.members[sid] = name
    where[sid] = room.code
    if room.host not in room.members:
        room.host = sid
    await sio.enter_room(sid, room.code)
    await announce(room)
    return {"room": room.view()}


async def library_track(track_id) -> dict:
    refusal = RoomError("Only library tracks can play in a room")
    try:
        wanted = select(Track).where(Track.id == parse_id(str(track_id)), Track.source == "library")
    except ApiError:
        raise refusal from None
    async with database.session() as db:
        track = await db.scalar(wanted)
    if not track:
        raise refusal
    return public_track(track)


@sio.event
async def connect(sid, environ, _auth=None):
    try:
        cookie = SimpleCookie(environ.get("HTTP_COOKIE", "")).get(COOKIE)
    except CookieError:
        cookie = None
    async with database.session() as db:
        user = await user_from_token(db, cookie.value if cookie else None)
    if not user:
        raise ConnectionRefusedError("Please sign in first")
    await sio.save_session(sid, {"name": user.name})


@sio.event
async def disconnect(sid, _reason=None):
    await step_out(sid)


@on("clock")
async def clock(_sid):
    return {"now": now_ms()}


@on("room:create")
async def create(sid):
    await step_out(sid)
    code = ""
    while not code or code in rooms:
        code = "".join(secrets.choice(LETTERS) for _ in range(6))
    rooms[code] = Room(code, host=sid)
    return await step_in(sid, rooms[code])


@on("room:join")
async def join(sid, code=None):
    room = rooms.get(str(code).upper())
    if not room:
        raise RoomError("That room has ended, or the code is wrong")
    if where.get(sid) == room.code:
        return {"room": room.view()}
    if len(room.members) >= MAX_MEMBERS:
        raise RoomError("That room is full")
    await step_out(sid)
    return await step_in(sid, room)


@on("room:leave")
async def leave(sid):
    await step_out(sid)


@on("room:control")
async def control(sid, state=None):
    def mine() -> Room:
        room = rooms.get(where.get(sid, ""))
        if not room or room.host != sid:
            raise RoomError("Only the host controls the music")
        return room

    state = state if isinstance(state, dict) else {}
    position = state.get("position")
    if isinstance(position, bool) or not isinstance(position, int | float) or not math.isfinite(position) or position < 0:
        raise RoomError("Bad position")
    track = mine().track
    if not track or track["id"] != state.get("track"):
        track = await library_track(state.get("track"))
    room = mine()  # checked again: the host may have changed during the lookup
    room.track, room.playing = track, state.get("playing") is True
    room.position, room.at = min(position, track["duration"]), now_ms()
    await announce(room)


@on("room:suggest")
async def suggest(sid, track_id=None):
    track = await library_track(track_id)
    room = rooms.get(where.get(sid, ""))
    if not room:
        raise RoomError("Join a room first")
    await sio.emit("suggestion", {"track": track, "from": room.members[sid]}, to=room.host)
