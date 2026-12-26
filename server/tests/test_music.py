import asyncio
import socket
from types import SimpleNamespace

import httpx
import pytest
import socketio
import uvicorn
from sqlalchemy import select

from app import rooms, spotify
from app.auth import COOKIE
from app.config import config
from app.main import app
from app.models import Track
from app.recommend import company_of, recommend


@pytest.fixture
async def ids(db):
    return {t.key: str(t.id) for t in await db.scalars(select(Track).where(Track.source == "library"))}


async def create(person, **changes):
    reply = await person.post("/api/playlists", json={"name": "Mix", **changes})
    assert reply.status_code == 201, reply.text
    return f"/api/playlists/{reply.json()['playlist']['id']}"


async def test_search_seeking_and_paths_outside_the_music_folder(guest):
    found = (await guest.get("/api/tracks?q=vector night")).json()["tracks"]
    assert sorted(t["title"] for t in found) == ["Neon Toll Gate", "Outer Ring Road"]
    assert (await guest.get("/api/tracks?q=(")).json()["tracks"] == []
    assert "Dub" in (await guest.get("/api/genres")).json()["genres"]
    dub = (await guest.get("/api/tracks?genre=Dub")).json()["tracks"]
    assert sorted(t["title"] for t in dub) == ["Charminar Dub", "Slow Lift"]
    part = await guest.get(found[0]["audio"], headers={"range": "bytes=0-99"})
    assert (part.status_code, part.headers["content-type"], len(part.content)) == (206, "audio/mpeg", 100)
    assert (await guest.get("/media/audio/..%2faudio.json")).status_code == 404


async def test_playlists_add_refuse_duplicates_reorder_without_losing_tracks_and_remove(me, ids):
    url = await create(me)
    for key in ("kite-day", "slow-lift", "tape-fire"):
        assert (await me.post(f"{url}/tracks", json={"track": ids[key]})).status_code == 204
    again = await me.post(f"{url}/tracks", json={"track": ids["kite-day"]})
    assert (again.status_code, again.json()["error"]) == (409, "Kite Day is already in Mix")

    async def order(*keys):
        return (await me.put(f"{url}/order", json={"tracks": [ids[k] for k in keys]})).status_code

    assert await order("tape-fire", "kite-day", "slow-lift") == 204
    assert await order("kite-day", "slow-lift") == 409
    assert await order("tape-fire", "tape-fire", "kite-day") == 409
    assert (await me.delete(f"{url}/tracks/{ids['kite-day']}")).status_code == 204
    page = (await me.get(url)).json()
    assert [t["title"] for t in page["playlist"]["tracks"]] == ["Tape Fire", "Slow Lift"]
    assert len(page["suggestions"]) == 4
    assert "Tape Fire" not in [t["title"] for t in page["suggestions"]]


async def test_adding_many_tracks_at_once_keeps_them_all(me, ids):
    url = await create(me)
    adds = [me.post(f"{url}/tracks", json={"track": track}) for track in [*ids.values(), *ids.values()]]
    codes = [reply.status_code for reply in await asyncio.gather(*adds)]
    assert (codes.count(204), codes.count(409)) == (len(ids), len(ids))
    tracks = (await me.get(url)).json()["playlist"]["tracks"]
    assert {t["id"] for t in tracks} == set(ids.values())


async def test_private_playlists_stay_private_and_shared_ones_are_read_only_for_others(guest, sign_up, ids):
    me, other = await sign_up(), await sign_up()
    url = await create(me)
    assert (await other.get(url)).status_code == 404
    assert (await other.delete(url)).status_code == 404
    assert (await me.patch(url, json={"name": " "})).json()["error"] == "Give the playlist a name"
    shared = (await me.patch(url, json={"shared": True})).json()["playlist"]
    assert (shared["shared"], shared["name"]) == (True, "Mix")
    assert (await guest.get(url)).status_code == 200
    assert (await guest.patch(url, json={"name": "Mine now"})).status_code == 401
    assert (await other.patch(url, json={"name": "Mine now"})).status_code == 403
    assert (await other.post(f"{url}/tracks", json={"track": ids["kite-day"]})).status_code == 403
    assert (await me.delete(url)).status_code == 204
    assert (await me.get(url)).status_code == 404


async def test_likes_and_plays_shape_recommendations(me, ids):
    assert (await me.get("/api/me/home")).json()["recommended"] == []
    assert (await me.put(f"/api/me/likes/{ids['warehouse-nine']}")).status_code == 204
    assert (await me.post("/api/me/plays", json={"track": ids["night-bus-home"]})).status_code == 204
    assert (await me.post("/api/me/plays", json={"track": "nope"})).status_code == 404
    home = (await me.get("/api/me/home")).json()
    assert (home["recommended"][0]["title"], home["recommended"][0]["because"]) == ("Copper Wire", "Warehouse Nine")
    assert [t["title"] for t in home["recent"]] == ["Night Bus Home"]
    assert (await me.delete(f"/api/me/likes/{ids['warehouse-nine']}")).status_code == 204
    assert (await me.get("/api/me/likes")).json()["tracks"] == []


def test_tracks_that_share_playlists_pull_each_other_up():
    tracks = [
        SimpleNamespace(id=i, title=i, artist=i, plays=0, genre=None, moods=[], bpm=None, energy=None) for i in "abc"
    ]
    picks = recommend(tracks, {"a": 1}, company_of([["a", "c"], ["a", "c"], ["b"]]))
    assert [track.title for track, _ in picks] == ["c", "b"]


async def test_spotify_shares_one_token_trusts_only_its_own_details_and_explains_failures(me, monkeypatch):
    assert (await me.get("/api/spotify/search?q=x")).status_code == 404
    item = {
        "id": "A" * 22, "name": "Real Name", "artists": [{"name": "Someone"}], "duration_ms": 61_000,
        "album": {"images": [{"url": "https://i.scdn.co/1"}]},
    }
    tokens, status = [], 200

    def web(request):
        if request.url.host == "accounts.spotify.com":
            tokens.append(request)
            return httpx.Response(200, json={"access_token": "t", "expires_in": 3600})
        if status != 200:
            return httpx.Response(status)
        return httpx.Response(200, json={"tracks": {"items": [item]}} if request.url.path == "/v1/search" else item)

    config.spotify = {"id": "a", "secret": "b", "market": "IN"}
    monkeypatch.setattr(spotify, "http", httpx.AsyncClient(transport=httpx.MockTransport(web)))
    monkeypatch.setattr(spotify, "token", spotify.Token())
    replies = await asyncio.gather(*(me.get("/api/spotify/search?q=song") for _ in range(3)))
    assert [r.json()["tracks"][0]["title"] for r in replies] == ["Real Name"] * 3
    assert len(tokens) == 1
    url = await create(me)
    assert (await me.post(f"{url}/tracks", json={"spotifyId": item["id"], "title": "Fake"})).status_code == 204
    saved = (await me.get(url)).json()["playlist"]["tracks"][0]
    assert (saved["title"], saved["spotifyId"]) == ("Real Name", item["id"])
    assert (await me.post(f"{url}/tracks", json={"spotifyId": "../me"})).status_code == 400
    status = 429
    assert "busy" in (await me.get("/api/spotify/search?q=song")).json()["error"]


async def test_rooms_guests_follow_only_the_host_controls_and_hosting_passes_on(sign_up, ids, monkeypatch):
    monkeypatch.setattr(rooms, "EMPTY_ROOM_SECONDS", 0.05)
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(app, port=port, lifespan="off", log_level="error"))
    running = asyncio.create_task(server.serve())
    while not server.started:
        await asyncio.sleep(0.02)
    url = f"http://127.0.0.1:{port}"

    async def join():
        person = await sign_up()
        live = socketio.AsyncClient()
        live.room, live.suggested = None, []
        live.on("room", lambda room: setattr(live, "room", room))
        live.on("suggestion", lambda s: live.suggested.append(s["track"]["title"]))
        await live.connect(url, headers={"Cookie": f"{COOKIE}={person.cookies[COOKIE]}"})
        return live

    async def until(check):
        async with asyncio.timeout(3):
            while not check():
                await asyncio.sleep(0.02)

    with pytest.raises(socketio.exceptions.ConnectionError):
        await socketio.AsyncClient().connect(url)
    host, guest = await join(), await join()
    code = (await host.call("room:create"))["room"]["code"]
    assert "error" in await guest.call("room:join", "NOPE00")
    await guest.call("room:join", code.lower())

    kite = {"track": ids["kite-day"], "playing": True, "position": 12}
    await host.call("room:control", kite)
    await until(lambda: guest.room["playing"] and guest.room["position"] == 12)
    assert guest.room["track"]["title"] == "Kite Day"
    assert "host" in (await guest.call("room:control", kite))["error"]
    for bad in ({**kite, "position": "x"}, {**kite, "position": -1}, "nonsense", None):
        assert "error" in await host.call("room:control", bad)
    await guest.call("room:suggest", ids["slow-lift"])
    await until(lambda: host.suggested == ["Slow Lift"])

    await host.disconnect()
    await until(lambda: guest.room["host"] == guest.get_sid())
    assert guest.room["playing"] and len(guest.room["members"]) == 1
    await guest.call("room:leave")
    await asyncio.sleep(0.15)
    assert "error" in await guest.call("room:join", code)
    await guest.disconnect()
    server.should_exit = True
    await running
