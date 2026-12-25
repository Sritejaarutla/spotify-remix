import { expect, test } from 'vitest';
import { cycleRepeat, follow, initialPlayer, next, playerReducer, playFrom, playNext, previous, setPlaying, toggleShuffle } from './player.js';

const track = (id, source = 'library') => ({ id, source });
const tracks = ['a', 'b', 'c', 'd', 'e'].map((id) => track(id));
const run = (state, ...actions) => actions.reduce(playerReducer, state);
const start = (id) => run(initialPlayer, playFrom({ tracks, track: track(id) }));
const now = (s) => s.queue[s.index].id;

test('plays from the chosen track and stops after the last one', () => {
  let s = start('d');
  expect([now(s), s.playing]).toEqual(['d', true]);
  s = run(s, next(), next());
  expect([now(s), s.playing]).toEqual(['e', false]);
  expect(now(run(s, previous()))).toBe('d');
});
test('repeat all wraps around', () => {
  expect(now(run(start('e'), cycleRepeat(), next()))).toBe('a');
});
test('shuffle keeps the current track and every other track, and undoes cleanly', () => {
  const mixed = run(start('b'), toggleShuffle());
  expect(now(mixed)).toBe('b');
  expect(mixed.queue.map((t) => t.id).sort()).toEqual(['a', 'b', 'c', 'd', 'e']);
  const back = run(mixed, next(), toggleShuffle());
  expect(back.queue.map((t) => t.id)).toEqual(['a', 'b', 'c', 'd', 'e']);
  expect(now(back)).toBe(now(run(mixed, next())));
});
test('starting with shuffle on still covers the whole list', () => {
  const s = run(initialPlayer, toggleShuffle(), playFrom({ tracks, track: track('c') }));
  expect(now(s)).toBe('c');
  expect(new Set(s.queue.map((t) => t.id)).size).toBe(5);
});
test('Spotify tracks open their own player and are skipped in the queue', () => {
  const list = [track('a'), track('x', 'spotify'), track('b')];
  expect(run(initialPlayer, playFrom({ tracks: list, track: list[1] }))).toMatchObject({ playing: false, spotify: { id: 'x' } });
  expect(now(run(initialPlayer, playFrom({ tracks: list, track: list[0] }), next()))).toBe('b');
});
test('play next, following a host, and nothing to play', () => {
  expect(now(run(start('a'), playNext(track('z')), next()))).toBe('z');
  expect(run(start('a'), follow({ track: track('q'), playing: false }))).toMatchObject({ queue: [{ id: 'q' }], playing: false });
  expect(run(initialPlayer, setPlaying(true)).playing).toBe(false);
});
