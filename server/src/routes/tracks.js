import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { escapeRegex, HttpError, objectId, parse } from '../lib/http.js';
import { companyOf, recommend } from '../lib/recommend.js';
import { searchSpotify } from '../lib/spotify.js';
import { requireAuth } from '../middleware/auth.js';
import { Play, Playlist } from '../models/Playlist.js';
import { Track } from '../models/Track.js';
import { User } from '../models/User.js';

export async function findTrack(id) {
  const track = await Track.findById(objectId(id));
  if (!track) throw new HttpError(404, 'We could not find that track');
  return track;
}
export const sharedCompany = async () =>
  companyOf((await Playlist.find({ shared: true }).sort({ updatedAt: -1 }).limit(2000).select('tracks').lean()).map((p) => p.tracks));

const inOrder = (ids, tracks) => {
  const byId = new Map(tracks.map((t) => [t.id, t]));
  return ids.map((id) => byId.get(String(id))).filter(Boolean);
};

export function trackRoutes() {
  const router = Router();

  router.get('/tracks', async (req, res) => {
    const { q, genre } = parse(z.object({ q: z.string().trim().max(80).default(''), genre: z.string().max(30).default('') }), req.query);
    const filter = { source: 'library' };
    if (genre) filter.genre = genre;
    if (q) {
      filter.$and = q.split(/\s+/).map((word) => {
        const rx = new RegExp(escapeRegex(word), 'i');
        return { $or: [{ title: rx }, { artist: rx }, { genre: rx }, { moods: rx }] };
      });
    }
    const tracks = await Track.find(filter).sort({ plays: -1, title: 1 });
    res.json({ tracks: tracks.map((t) => t.toPublic()) });
  });

  router.get('/genres', async (_req, res) => {
    res.json({ genres: (await Track.distinct('genre', { source: 'library' })).sort() });
  });

  const limiter = rateLimit({ windowMs: 60_000, limit: 30, message: { error: 'That is a lot of searching. Wait a minute.' } });
  router.get('/spotify/search', requireAuth, limiter, async (req, res) => {
    const { q } = parse(z.object({ q: z.string().trim().min(1).max(80) }), req.query);
    res.json({ tracks: await searchSpotify(q) });
  });

  router.get('/me/home', requireAuth, async (req, res) => {
    const user = req.user._id;
    const [tracks, plays, own, company] = await Promise.all([
      Track.find({ source: 'library' }),
      Play.find({ user }).sort({ at: -1 }).limit(100),
      Playlist.find({ owner: user }).select('tracks'),
      sharedCompany(),
    ]);
    const seeds = new Map();
    const bump = (id, weight) => seeds.set(String(id), (seeds.get(String(id)) ?? 0) + weight);
    for (const id of req.user.likes) bump(id, 1);
    for (const list of own) for (const id of list.tracks) bump(id, 0.6);
    plays.forEach((p, i) => bump(p.track, 0.25 * 0.95 ** i)); // recent plays count most
    const recent = [...new Set(plays.map((p) => String(p.track)))].slice(0, 6);
    res.json({
      recommended: recommend(tracks, seeds, company).map(({ track, because }) => ({ ...track.toPublic(), because })),
      recent: inOrder(recent, tracks).map((t) => t.toPublic()),
    });
  });

  router.get('/me/likes', requireAuth, async (req, res) => {
    const tracks = await Track.find({ _id: { $in: req.user.likes } });
    res.json({ tracks: inOrder([...req.user.likes].reverse(), tracks).map((t) => t.toPublic()) });
  });
  router.put('/me/likes/:id', requireAuth, async (req, res) => {
    const track = await findTrack(req.params.id);
    await User.updateOne({ _id: req.user._id }, { $addToSet: { likes: track._id } });
    res.status(204).end();
  });
  router.delete('/me/likes/:id', requireAuth, async (req, res) => {
    await User.updateOne({ _id: req.user._id }, { $pull: { likes: objectId(req.params.id) } });
    res.status(204).end();
  });
  router.post('/me/plays', requireAuth, async (req, res) => {
    const track = await findTrack(req.body?.track);
    await Play.create({ user: req.user._id, track: track._id });
    await Track.updateOne({ _id: track._id }, { $inc: { plays: 1 } });
    res.status(204).end();
  });
  return router;
}
