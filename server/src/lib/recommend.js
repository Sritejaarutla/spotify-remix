/**
 * Two signals decide what to suggest:
 *  - sound: genre, moods, tempo, energy and artist in common with what you like
 *  - company: how often a track sits next to your tracks in people's playlists
 */
const close = (a, b, range) => (a == null || b == null ? 0 : Math.max(0, 1 - Math.abs(a - b) / range));

export function soundMatch(a, b) {
  const moods = a.moods.filter((m) => b.moods.includes(m)).length;
  return (
    (a.genre && a.genre === b.genre ? 1 : 0) +
    (a.artist === b.artist ? 0.6 : 0) +
    moods * 0.5 +
    close(a.bpm, b.bpm, 50) * 0.5 +
    close(a.energy, b.energy, 0.6) * 0.5
  );
}

/** playlists: arrays of track ids. Returns company(a, b), from 0 to 1. */
export function companyOf(playlists) {
  const together = new Map();
  const count = new Map();
  for (const list of playlists) {
    const ids = [...new Set(list.map(String))];
    for (const a of ids) {
      count.set(a, (count.get(a) ?? 0) + 1);
      for (const b of ids) if (a !== b) together.set(`${a}|${b}`, (together.get(`${a}|${b}`) ?? 0) + 1);
    }
  }
  return (a, b) => (together.get(`${a}|${b}`) ?? 0) / Math.sqrt((count.get(a) ?? 1) * (count.get(b) ?? 1));
}

/** seeds: Map of track id to weight. Seeds themselves are never suggested. */
export function recommend(tracks, seeds, company = () => 0, limit = 8) {
  const liked = tracks.filter((t) => seeds.get(String(t._id)) > 0);
  if (!liked.length) return [];
  return tracks
    .filter((t) => !seeds.has(String(t._id)))
    .map((track) => {
      const reasons = liked.map((seed) => ({
        seed,
        score: seeds.get(String(seed._id)) * (soundMatch(seed, track) + 2 * company(String(seed._id), String(track._id))),
      }));
      const best = reasons.reduce((a, b) => (b.score > a.score ? b : a));
      // Mostly the closest match, so varied taste does not average out to bland.
      const average = reasons.reduce((s, r) => s + r.score, 0) / reasons.length;
      return { track, because: best.seed.title, score: best.score * 0.6 + average * 0.4 };
    })
    .sort((a, b) => b.score - a.score || b.track.plays - a.track.plays)
    .slice(0, limit);
}
