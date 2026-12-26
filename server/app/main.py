from contextlib import asynccontextmanager

import socketio
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles

from . import auth, playlists, tracks
from .catalogue import MEDIA
from .config import config
from .db import db
from .errors import add_error_handlers
from .rooms import sio
from .security import SecurityHeaders
from .seed import seed
from .site import serve_site


async def create_indexes():
    await db.users.create_index("email", unique=True)
    await db.tracks.create_index("key", unique=True)
    await db.tracks.create_index("source")
    await db.playlists.create_index("owner")
    await db.playlists.create_index({"shared": 1, "updatedAt": -1})
    await db.plays.create_index({"user": 1, "at": -1})


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.connect(config.mongo_uri)
    await create_indexes()
    if config.demo and not await db.tracks.estimated_document_count():
        await seed()
    print(f"Spotify Remix is running at http://localhost:{config.port}", flush=True)
    yield
    await db.close()


show_docs = config.demo or not config.production
api = FastAPI(
    title="Spotify Remix", version="2.0.0", lifespan=lifespan, redoc_url=None,
    docs_url="/api/docs" if show_docs else None, openapi_url="/api/openapi.json" if show_docs else None,
)
add_error_handlers(api)


@api.get("/api/health", tags=["server"])
async def health():
    return {"ok": True}


@api.get("/api/config", tags=["server"])
async def public_config():
    return {"demo": config.demo, "spotify": config.spotify is not None}


for module in (auth, playlists, tracks):
    api.include_router(module.router, prefix="/api")
# StaticFiles answers Range requests, which is what makes seeking work.
api.mount("/media/audio", StaticFiles(directory=MEDIA / "audio"))
serve_site(api)
api.add_middleware(
    SecurityHeaders,
    # Spotify's covers and its own player
    policy={"img-src": "'self' data: https://i.scdn.co", "frame-src": "https://open.spotify.com"},
    headers={"Referrer-Policy": "strict-origin-when-cross-origin"},
)

live = socketio.ASGIApp(sio)


async def app(scope, receive, send):
    """WebSocket traffic goes to Socket.IO, everything else to FastAPI."""
    is_live = scope["type"] != "lifespan" and scope["path"].startswith("/socket.io")
    await (live if is_live else api)(scope, receive, send)
