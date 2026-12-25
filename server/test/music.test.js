import { createServer } from 'node:http';
import { io as connect } from 'socket.io-client';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, expect, test, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { config } from '../src/config.js';
import { companyOf, recommend } from '../src/lib/recommend.js';
import { forgetToken } from '../src/lib/spotify.js';
import { Track } from '../src/models/Track.js';
import { attachRooms } from '../src/rooms.js';
import { seed } from '../src/seed.js';
import { signedIn, startDb, stopDb } from './setup.js';

const app = createApp();
const id = {};
beforeAll(async () => {
  await startDb();
  await seed();
  for (const t of await Track.find()) id[t.key] = t.id;
});
afterAll(stopDb);
afterEach(() => {
  vi.unstubAllGlobals();
  config.spotify = null;
  forgetToken();
});
const create = async (me, extra) => (await me.post('/api/playlists').send({ name: 'Mix', ...extra }).expect(201)).body.playlist;

test('search, seeking inside a song, and paths outside the music folder', async () => {
  const found = (await request(app).get('/api/tracks?q=vector night')).body.tracks;
  expect(found.map((t) => t.title).sort()).toEqual(['Neon Toll Gate', 'Outer Ring Road']);
  const part = await request(app).get(found[0].audio).set('Range', 'bytes=0-99').expect(206);
  expect(part.headers['content-type']).toBe('audio/mpeg');
  await request(app).get('/media/audio/..%2faudio.json').expect((res) => expect(res.status).toBeGreaterThanOrEqual(400));
});

test('playlists: add, refuse duplicates, reorder without losing tracks, remove', async () => {
  const me = await signedIn(app);
  const { id: list } = await create(me);
  for (const key of ['kite-day', 'slow-lift', 'tape-fire']) await me.post(`/api/playlists/${list}/tracks`).send({ track: id[key] }).expect(204);
  await me.post(`/api/playlists/${list}/tracks`).send({ track: id['kite-day'] }).expect(409);
  const order = [id['tape-fire'], id['kite-day'], id['slow-lift']];
  await me.put(`/api/playlists/${list}/order`).send({ tracks: order }).expect(204);
  await me.put(`/api/playlists/${list}/order`).send({ tracks: order.slice(1) }).expect(409);
  await me.put(`/api/playlists/${list}/order`).send({ tracks: [order[0], order[0], order[1]] }).expect(409);
  await me.delete(`/api/playlists/${list}/tracks/${id['kite-day']}`).expect(204);
  const { playlist, suggestions } = (await me.get(`/api/playlists/${list}`)).body;
  expect(playlist.tracks.map((t) => t.title)).toEqual(['Tape Fire', 'Slow Lift']);
  expect(suggestions).toHaveLength(4);
  expect(suggestions.map((t) => t.title)).not.toContain('Tape Fire');
});

test('private playlists stay private, and shared ones are read-only for others', async () => {
  const [me, other] = [await signedIn(app), await signedIn(app)];
  const { id: list } = await create(me);
  await other.get(`/api/playlists/${list}`).expect(404);
  await other.delete(`/api/playlists/${list}`).expect(404);
  await me.patch(`/api/playlists/${list}`).send({ shared: true }).expect(200);
  await request(app).get(`/api/playlists/${list}`).expect(200);
  await other.patch(`/api/playlists/${list}`).send({ name: 'Mine now' }).expect(403);
  await other.post(`/api/playlists/${list}/tracks`).send({ track: id['kite-day'] }).expect(403);
});

test('likes and plays shape recommendations', async () => {
  const me = await signedIn(app);
  expect((await me.get('/api/me/home')).body.recommended).toEqual([]);
  await me.put(`/api/me/likes/${id['warehouse-nine']}`).expect(204);
  await me.post('/api/me/plays').send({ track: id['night-bus-home'] }).expect(204);
  await me.post('/api/me/plays').send({ track: 'nope' }).expect(404);
  const home = (await me.get('/api/me/home')).body;
  expect(home.recommended[0]).toMatchObject({ title: 'Copper Wire', because: 'Warehouse Nine' });
  expect(home.recent.map((t) => t.title)).toEqual(['Night Bus Home']);
  await me.delete(`/api/me/likes/${id['warehouse-nine']}`).expect(204);
  expect((await me.get('/api/me/likes')).body.tracks).toEqual([]);
});

test('tracks that share playlists pull each other up', () => {
  const t = (_id) => ({ _id, title: _id, artist: _id, moods: [], plays: 0 });
  const picks = recommend([t('a'), t('b'), t('c')], new Map([['a', 1]]), companyOf([['a', 'c'], ['a', 'c'], ['b']]));
  expect(picks.map((p) => p.track.title)).toEqual(['c', 'b']);
});

test('Spotify: one token for many searches, imports use Spotify’s details, failures read well', async () => {
  const me = await signedIn(app);
  await me.get('/api/spotify/search?q=x').expect(404);
  config.spotify = { id: 'a', secret: 'b', market: 'IN' };
  const item = { id: 'A'.repeat(22), name: 'Real Name', artists: [{ name: 'Someone' }], duration_ms: 61_000, album: { images: [{ url: 'https://i.scdn.co/1' }] } };
  let status = 200;
  const web = vi.fn(async (url) => {
    if (url.includes('accounts')) return Response.json({ access_token: 't', expires_in: 3600 });
    if (status !== 200) return new Response('', { status });
    return Response.json(url.includes('/search') ? { tracks: { items: [item] } } : item);
  });
  vi.stubGlobal('fetch', web);
  await Promise.all([1, 2, 3].map(() => me.get('/api/spotify/search?q=song').expect(200)));
  expect(web.mock.calls.filter(([u]) => u.includes('accounts'))).toHaveLength(1);
  const { id: list } = await create(me);
  await me.post(`/api/playlists/${list}/tracks`).send({ spotifyId: item.id, title: 'Fake' }).expect(204);
  expect((await me.get(`/api/playlists/${list}`)).body.playlist.tracks[0]).toMatchObject({ title: 'Real Name', spotifyId: item.id });
  await me.post(`/api/playlists/${list}/tracks`).send({ spotifyId: '../me' }).expect(400);
  status = 429;
  expect((await me.get('/api/spotify/search?q=song').expect(429)).body.error).toMatch(/busy/);
});

test('rooms: guests follow, only the host controls, and hosting passes on', async () => {
  const server = createServer(app);
  const io = attachRooms(server, { emptyRoomLife: 50 });
  await new Promise((done) => server.listen(0, done));
  const join = async () => {
    const me = await signedIn(app);
    const socket = connect(`http://localhost:${server.address().port}`, { extraHeaders: { cookie: me.cookie }, forceNew: true });
    socket.on('room', (room) => { socket.room = room; });
    await new Promise((r) => socket.on('connect', r));
    return socket;
  };
  const [host, guest] = [await join(), await join()];
  const { room } = await host.emitWithAck('room:create');
  expect(room.code).toMatch(/^[A-Z2-9]{6}$/);
  expect((await guest.emitWithAck('room:join', 'NOPE00')).error).toBeTruthy();
  await guest.emitWithAck('room:join', room.code.toLowerCase());

  await host.emitWithAck('room:control', { track: id['kite-day'], playing: true, position: 12 });
  await vi.waitFor(() => expect(guest.room).toMatchObject({ playing: true, position: 12, track: { title: 'Kite Day' } }));
  expect((await guest.emitWithAck('room:control', { track: id['kite-day'], playing: false, position: 0 })).error).toMatch(/host/);
  expect((await host.emitWithAck('room:control', { track: id['kite-day'], playing: true, position: 'x' })).error).toBeTruthy();
  expect((await host.emitWithAck('room:control')).error).toBeTruthy();

  const suggestion = new Promise((r) => host.on('suggestion', r));
  await guest.emitWithAck('room:suggest', id['slow-lift']);
  expect((await suggestion).track.title).toBe('Slow Lift');

  host.close();
  await vi.waitFor(() => expect(guest.room).toMatchObject({ host: guest.id, playing: true }));
  expect(guest.room.members).toHaveLength(1);
  await guest.emitWithAck('room:leave');
  await new Promise((r) => setTimeout(r, 100));
  expect((await guest.emitWithAck('room:join', room.code)).error).toBeTruthy();
  guest.close();
  await io.close();
});
