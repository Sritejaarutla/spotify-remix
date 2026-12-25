import { randomInt } from 'node:crypto';
import mongoose from 'mongoose';
import { Server } from 'socket.io';
import { userFromCookies } from './middleware/auth.js';
import { Track } from './models/Track.js';

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no look-alikes such as 0 and O
const EMPTY_ROOM_LIFE = 60_000; // lets a lone host refresh the page
const MAX_MEMBERS = 50;
const newCode = () => Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('');

/**
 * Listening rooms. The host's player is the source of truth and everyone else
 * follows it. The server stores "position P at moment T", so a guest joining
 * halfway through a song can work out where the song is right now.
 *
 * Rooms live in memory: running several servers would need the Socket.IO Redis
 * adapter and a shared store.
 */
export function attachRooms(server, { emptyRoomLife = EMPTY_ROOM_LIFE } = {}) {
  const io = new Server(server, { maxHttpBufferSize: 10_000 });
  const rooms = new Map();

  io.use(async (socket, next) => {
    const { origin, host } = socket.handshake.headers;
    // Browsers send cookies to any address, so other sites are turned away here.
    if (process.env.NODE_ENV === 'production' && origin && URL.canParse(origin) && new URL(origin).host !== host) {
      return next(new Error('Wrong origin'));
    }
    const user = await userFromCookies(socket.handshake.headers.cookie).catch(() => null);
    if (!user) return next(new Error('Please sign in first'));
    socket.data.user = { id: user.id, name: user.name };
    return next();
  });

  const view = (room) => ({
    code: room.code, host: room.host, track: room.track, playing: room.playing, position: room.position, at: room.at,
    members: [...room.members].map(([id, name]) => ({ id, name })),
  });
  const announce = (room) => io.to(room.code).emit('room', view(room));

  function leave(socket) {
    const room = rooms.get(socket.data.room);
    socket.data.room = null;
    if (!room?.members.delete(socket.id)) return;
    socket.leave(room.code);
    if (!room.members.size) {
      room.position = room.playing ? room.position + (Date.now() - room.at) / 1000 : room.position;
      Object.assign(room, { playing: false, at: Date.now() });
      room.timer = setTimeout(() => rooms.delete(room.code), emptyRoomLife);
      room.timer.unref();
      return;
    }
    // Whoever has been there longest takes over, so the music keeps going.
    if (room.host === socket.id) [room.host] = room.members.keys();
    announce(room);
  }
  function enter(socket, room) {
    clearTimeout(room.timer);
    room.members.set(socket.id, socket.data.user.name);
    if (!room.members.has(room.host)) room.host = socket.id;
    socket.data.room = room.code;
    socket.join(room.code);
    announce(room);
  }

  io.on('connection', (socket) => {
    const on = (event, handler) =>
      socket.on(event, async (...args) => {
        const reply = typeof args.at(-1) === 'function' ? args.pop() : () => {};
        try {
          reply({ ok: true, ...(await handler(...args)) });
        } catch (err) {
          if (!err.expected) console.error(err);
          reply({ error: err.expected ? err.message : 'Something went wrong' });
        }
      });
    const fail = (message) => {
      throw Object.assign(new Error(message), { expected: true });
    };
    const library = async (id) => {
      const track = mongoose.isObjectIdOrHexString(id) && (await Track.findOne({ _id: id, source: 'library' }));
      return track ? track.toPublic() : fail('Only library tracks can play in a room');
    };

    on('clock', () => ({ now: Date.now() }));

    on('room:create', () => {
      leave(socket);
      let code = newCode();
      while (rooms.has(code)) code = newCode();
      const room = { code, host: socket.id, members: new Map(), track: null, playing: false, position: 0, at: Date.now() };
      rooms.set(code, room);
      enter(socket, room);
      return { room: view(room) };
    });

    on('room:join', (code) => {
      const room = rooms.get(String(code).toUpperCase());
      if (!room) fail('That room has ended, or the code is wrong');
      if (socket.data.room === room.code) return { room: view(room) };
      if (room.members.size >= MAX_MEMBERS) fail('That room is full');
      leave(socket);
      enter(socket, room);
      return { room: view(room) };
    });

    on('room:leave', () => leave(socket));

    on('room:control', async ({ track, playing, position } = {}) => {
      const mine = () => {
        const room = rooms.get(socket.data.room);
        return room?.host === socket.id ? room : fail('Only the host controls the music');
      };
      if (!Number.isFinite(position) || position < 0) fail('Bad position');
      const current = mine().track;
      const next = current?.id === track ? current : await library(track);
      const room = mine(); // checked again: the host may have changed during the lookup
      Object.assign(room, { track: next, playing: playing === true, position: Math.min(position, next.duration), at: Date.now() });
      announce(room);
    });

    on('room:suggest', async (id) => {
      const track = await library(id);
      const room = rooms.get(socket.data.room) ?? fail('Join a room first');
      io.to(room.host).emit('suggestion', { track, from: socket.data.user.name });
    });

    socket.on('disconnect', () => leave(socket));
  });
  return io;
}
