import { config } from '../config.js';
import { Track } from '../models/Track.js';
import { HttpError } from './http.js';

let token = { value: '', expires: 0 };
let pending = null;

async function call(url, options) {
  try {
    return await fetch(url, { ...options, signal: AbortSignal.timeout(8000) });
  } catch {
    throw new HttpError(502, 'Spotify is not answering right now');
  }
}

/** App token, kept until shortly before it runs out. Requests at the same time share one refresh. */
async function getToken() {
  if (Date.now() < token.expires) return token.value;
  pending ??= (async () => {
    const res = await call('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${config.spotify.id}:${config.spotify.secret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });
    if (!res.ok) throw new HttpError(502, 'Spotify did not accept this app’s keys');
    const body = await res.json();
    token = { value: body.access_token, expires: Date.now() + (body.expires_in - 60) * 1000 };
    return token.value;
  })().finally(() => {
    pending = null;
  });
  return pending;
}

async function get(path) {
  if (!config.spotify) throw new HttpError(404, 'Spotify search is not set up on this server');
  const res = await call(`https://api.spotify.com/v1${path}`, { headers: { Authorization: `Bearer ${await getToken()}` } });
  if (res.status === 401) token.expires = 0;
  if (res.status === 404 || res.status === 400) throw new HttpError(404, 'Spotify does not have that track');
  if (res.status === 429) throw new HttpError(429, 'Spotify is busy. Try again in a minute.');
  if (!res.ok) throw new HttpError(502, 'Spotify is not answering right now');
  return res.json();
}

const toTrack = (item) => ({
  source: 'spotify',
  key: `spotify:${item.id}`,
  title: item.name,
  artist: item.artists.map((a) => a.name).join(', '),
  duration: Math.round(item.duration_ms / 1000),
  image: item.album?.images?.at(-2)?.url ?? item.album?.images?.[0]?.url,
});

export async function searchSpotify(q) {
  // Personal-tier apps get at most 10 results a page (February 2026).
  const params = new URLSearchParams({ q, type: 'track', limit: 10, market: config.spotify?.market ?? '' });
  const { tracks } = await get(`/search?${params}`);
  return tracks.items.filter(Boolean).map((item) => {
    const track = toTrack(item);
    return { ...track, id: track.key, spotifyId: item.id, moods: [] };
  });
}

/** Saves a Spotify track by id. Details come from Spotify, never from the browser. */
export async function importTrack(spotifyId) {
  const key = `spotify:${spotifyId}`;
  const known = await Track.findOne({ key });
  if (known) return known;
  const details = toTrack(await get(`/tracks/${spotifyId}?market=${config.spotify?.market}`));
  return Track.findOneAndUpdate({ key }, { $setOnInsert: details }, { upsert: true, returnDocument: 'after' });
}
export const forgetToken = () => {
  token = { value: '', expires: 0 };
};
