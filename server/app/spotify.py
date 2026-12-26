"""Spotify's catalogue, through its Web API."""
import asyncio
import time

import httpx
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from .config import config
from .errors import ApiError
from .models import Track

http = httpx.AsyncClient(timeout=8)


class Token:
    """The app's access token, kept until shortly before it runs out. Requests at the same time share one refresh."""

    def __init__(self):
        self.value, self.expires, self.lock = "", 0.0, asyncio.Lock()

    async def get(self) -> str:
        async with self.lock:
            if time.monotonic() >= self.expires:
                reply = await call(
                    "POST", "https://accounts.spotify.com/api/token",
                    data={"grant_type": "client_credentials"}, auth=(config.spotify["id"], config.spotify["secret"]),
                )
                if not reply.is_success:
                    raise ApiError(502, "Spotify did not accept this app’s keys")
                body = reply.json()
                self.value, self.expires = body["access_token"], time.monotonic() + body["expires_in"] - 60
            return self.value


token = Token()


async def call(method: str, url: str, **options) -> httpx.Response:
    try:
        return await http.request(method, url, **options)
    except httpx.HTTPError:
        raise ApiError(502, "Spotify is not answering right now") from None


async def get(path: str, **params) -> dict:
    if not config.spotify:
        raise ApiError(404, "Spotify search is not set up on this server")
    headers = {"Authorization": f"Bearer {await token.get()}"}
    params["market"] = config.spotify["market"]
    reply = await call("GET", f"https://api.spotify.com/v1{path}", params=params, headers=headers)
    if reply.status_code == 401:
        token.expires = 0
    if reply.status_code in (400, 404):
        raise ApiError(404, "Spotify does not have that track")
    if reply.status_code == 429:
        raise ApiError(429, "Spotify is busy. Try again in a minute.")
    if not reply.is_success:
        raise ApiError(502, "Spotify is not answering right now")
    return reply.json()


def to_track(item: dict) -> dict:
    images = (item.get("album") or {}).get("images") or []  # largest first
    return {
        "source": "spotify", "key": f"spotify:{item['id']}", "title": item["name"],
        "artist": ", ".join(a["name"] for a in item["artists"]),
        "duration": round(item["duration_ms"] / 1000), "image": images[-2:][0]["url"] if images else None,
    }


async def search_spotify(q: str) -> list[dict]:
    # Personal-tier apps get at most 10 results a page (February 2026).
    found = await get("/search", q=q, type="track", limit=10)
    return [
        {**to_track(item), "moods": [], "id": f"spotify:{item['id']}", "spotifyId": item["id"]}
        for item in found["tracks"]["items"] if item
    ]


async def import_track(db: AsyncSession, spotify_id: str) -> Track:
    """Saves a Spotify track by id. Details come from Spotify, never from the browser."""
    known = select(Track).where(Track.key == f"spotify:{spotify_id}")
    track = await db.scalar(known)
    if not track:
        details = to_track(await get(f"/tracks/{spotify_id}"))
        await db.execute(insert(Track).values(**details).on_conflict_do_nothing())
        track = await db.scalar(known)
    return track
