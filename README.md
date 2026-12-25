# Spotify Remix

A music player with playlists, recommendations, and rooms where everyone hears the same moment of the same song.

![Spotify Remix home page](docs/home.png)

## What it does

- **Player** with a seekable waveform, queue, shuffle, repeat, and lock screen controls
- **Playlists** you can reorder by dragging or with buttons, keep private or share by link
- **Recommendations** for you and for each playlist
- **Listen together**: open a room, share the code, and guests' players follow yours. Guests can send tracks to your queue, and if you leave, someone else takes over
- **Spotify search** (optional): add tracks from Spotify's catalogue to playlists, played in Spotify's own embedded player

## Built with

React 19, Redux Toolkit, Vite, Socket.IO. Node, Express 5, MongoDB with Mongoose. Spotify Web API. Vitest and Supertest.

## How the interesting parts work

**Staying in sync** (`server/src/rooms.js`, `client/src/store/room.js`). The server stores "position P at time T" instead of streaming positions. Each guest measures how far its clock is from the server's, works out where the song should be now, and jumps only when it is more than 0.6 seconds off.

**Recommendations** (`server/src/lib/recommend.js`) mix two signals: how alike tracks sound (genre, mood, tempo, energy), and how often they share a playlist.

**Reordering** saves only if the new list holds exactly the same tracks and nothing changed meanwhile, so an edit in another tab can never drop a song.

## Run it

You need Node 22 or newer. Nothing else: the demo starts its own temporary database.

```bash
npm install
npm run demo
```

Open http://localhost:4200 and press **Use the demo account**. The first run downloads MongoDB (about 100 MB). Data is gone when you stop it.

To keep data, use Docker (`docker compose up --build`), or your own MongoDB:

```bash
cp .env.example .env     # set MONGODB_URI
npm run seed
npm run dev              # http://localhost:5175, reloads as you edit
```

## Spotify search (optional)

Create an app in the [Spotify dashboard](https://developer.spotify.com/dashboard) and put its id and secret in `.env`. Since February 2026 the app's owner needs Spotify Premium, and search returns up to 10 tracks at a time. Without keys, everything else works.

## Tests

```bash
npm test
```

The API tests run against a real MongoDB started just for them. GitHub Actions runs them on every push.

## Put it online

The `Dockerfile` builds one container that serves both the API and the site, so it runs on Render, Railway, Fly.io, Azure App Service or AWS. Set these there:

| Variable | Value |
| --- | --- |
| `MONGODB_URI` | A MongoDB Atlas (or other) connection string |
| `JWT_SECRET` | `openssl rand -hex 32`. The server will not start without it |
| `TRUST_PROXY` | `1` behind the host's load balancer |
| `SPOTIFY_CLIENT_ID`, `SPOTIFY_CLIENT_SECRET` | Optional, for Spotify search |

Leave `DEMO_MODE` unset: it creates accounts with public passwords. Run `npm run seed` once to add the catalogue.

Rooms live in the server's memory, so run a single instance. To run several, add the Socket.IO Redis adapter and move the rooms to Redis.

## Good to know

All 16 songs are original, composed in code by `tools/make_music.py`. The artists are invented. This is a learning project and is not affiliated with Spotify.

![Spotify Remix room page](docs/room.png)
