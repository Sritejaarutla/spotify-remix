import { Router } from 'express';
import { z } from 'zod';
import { HttpError, objectId, parse } from '../lib/http.js';
import { recommend } from '../lib/recommend.js';
import { importTrack } from '../lib/spotify.js';
import { requireAuth } from '../middleware/auth.js';
import { Playlist } from '../models/Playlist.js';
import { Track } from '../models/Track.js';
import { findTrack, sharedCompany } from './tracks.js';

const MAX_TRACKS = 500;
const details = z.object({
  name: z.string().trim().min(1, 'Give the playlist a name').max(80),
  description: z.string().trim().max(300).optional(),
  shared: z.boolean().optional(),
});
const addBody = z.union([
  z.object({ track: z.string().regex(/^[a-f\d]{24}$/) }),
  z.object({ spotifyId: z.string().regex(/^[A-Za-z0-9]{22}$/) }),
]);

const card = (p, me) => ({
  id: p.id, name: p.name, description: p.description, shared: p.shared, ownerName: p.ownerName,
  mine: !!me && p.owner.equals(me._id), count: p.tracks.length,
});

export function playlistRoutes() {
  const router = Router();

  /** Someone else's private playlist looks exactly like one that does not exist. */
  async function find(req, { own = false } = {}) {
    const playlist = await Playlist.findById(objectId(req.params.id));
    const mine = playlist && req.user && playlist.owner.equals(req.user._id);
    if (!playlist || !(mine || playlist.shared)) throw new HttpError(404, 'We could not find that playlist');
    if (own && !mine) throw new HttpError(403, 'Only the owner can change this playlist');
    return playlist;
  }

  router.get('/', async (req, res) => {
    const [mine, shared] = await Promise.all([
      req.user ? Playlist.find({ owner: req.user._id }).sort({ createdAt: -1 }) : [],
      Playlist.find({ shared: true, ...(req.user && { owner: { $ne: req.user._id } }) }).sort({ updatedAt: -1 }).limit(12),
    ]);
    res.json({ mine: mine.map((p) => card(p, req.user)), shared: shared.map((p) => card(p, req.user)) });
  });

  router.post('/', requireAuth, async (req, res) => {
    const body = parse(details, req.body);
    const playlist = await Playlist.create({ ...body, owner: req.user._id, ownerName: req.user.name });
    res.status(201).json({ playlist: card(playlist, req.user) });
  });

  router.get('/:id', async (req, res) => {
    const playlist = await find(req);
    const tracks = await Track.find({ _id: { $in: playlist.tracks } });
    const byId = new Map(tracks.map((t) => [t.id, t.toPublic()]));
    let suggestions = [];
    if (req.user && playlist.owner.equals(req.user._id)) {
      const library = await Track.find({ source: 'library' });
      const seeds = new Map(playlist.tracks.map((id) => [String(id), 1]));
      suggestions = recommend(library, seeds, await sharedCompany(), 4).map(({ track }) => track.toPublic());
    }
    res.json({
      playlist: { ...card(playlist, req.user), tracks: playlist.tracks.map((id) => byId.get(String(id))).filter(Boolean) },
      suggestions,
    });
  });

  router.patch('/:id', requireAuth, async (req, res) => {
    const playlist = await find(req, { own: true });
    playlist.set(parse(details.partial(), req.body));
    await playlist.save();
    res.json({ playlist: card(playlist, req.user) });
  });

  router.delete('/:id', requireAuth, async (req, res) => {
    await (await find(req, { own: true })).deleteOne();
    res.status(204).end();
  });

  router.post('/:id/tracks', requireAuth, async (req, res) => {
    const playlist = await find(req, { own: true });
    const body = parse(addBody, req.body);
    const track = body.track ? await findTrack(body.track) : await importTrack(body.spotifyId);
    const added = await Playlist.updateOne(
      { _id: playlist._id, tracks: { $ne: track._id }, [`tracks.${MAX_TRACKS - 1}`]: { $exists: false } },
      { $push: { tracks: track._id } },
    );
    if (!added.matchedCount) {
      throw new HttpError(409, playlist.tracks.length >= MAX_TRACKS ? 'This playlist is full' : `${track.title} is already in ${playlist.name}`);
    }
    res.status(204).end();
  });

  router.delete('/:id/tracks/:track', requireAuth, async (req, res) => {
    const playlist = await find(req, { own: true });
    await Playlist.updateOne({ _id: playlist._id }, { $pull: { tracks: objectId(req.params.track) } });
    res.status(204).end();
  });

  // The new order must hold exactly the same tracks, and it is only applied if
  // the list has not changed meanwhile, so reordering can never lose a track.
  router.put('/:id/order', requireAuth, async (req, res) => {
    const { tracks } = parse(z.object({ tracks: z.array(z.string()).max(MAX_TRACKS) }), req.body);
    const playlist = await find(req, { own: true });
    const same = [...tracks].sort().join() === playlist.tracks.map(String).sort().join();
    const saved = same && (await Playlist.updateOne({ _id: playlist._id, tracks: playlist.tracks }, { $set: { tracks } }));
    if (!saved?.matchedCount) throw new HttpError(409, 'This playlist changed somewhere else. Reload and try again.');
    res.status(204).end();
  });
  return router;
}
