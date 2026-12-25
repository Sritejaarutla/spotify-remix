import { createSlice } from '@reduxjs/toolkit';
import { io } from 'socket.io-client';
import { playNext } from './player.js';

const slice = createSlice({
  name: 'room',
  initialState: { room: null, me: null, offset: 0, online: true, notice: '' },
  reducers: {
    entered: (state, { payload }) => ({ ...state, ...payload, online: true }),
    updated(state, { payload }) {
      if (state.room) state.room = payload;
    },
    wentOffline(state) {
      state.online = false;
    },
    left: (state, { payload = '' }) => ({ ...state, room: null, me: null, online: true, notice: payload }),
    setNotice(state, { payload }) {
      state.notice = payload;
    },
  },
});
const { entered, updated, wentOffline, left } = slice.actions;
export const { setNotice } = slice.actions;
export const roomReducer = slice.reducer;

export const isHost = ({ room }) => !!room.room && room.room.host === room.me;
export const isGuest = ({ room }) => !!room.room && room.room.host !== room.me;

/** Where the host's song is right now, allowing for differing computer clocks. */
export function livePosition({ playing, position, at, track }, offset, now = Date.now()) {
  const target = playing ? position + (now + offset - at) / 1000 : position;
  return Math.min(Math.max(target, 0), track?.duration ?? 0);
}

let socket = null;
const ask = (event, ...args) => socket.timeout(8000).emitWithAck(event, ...args);

/** Estimates the server's clock from the fastest of four round trips. */
async function clockOffset() {
  let best = { trip: Infinity, offset: 0 };
  for (let i = 0; i < 4; i++) {
    const sent = Date.now();
    const { now } = await ask('clock');
    const trip = Date.now() - sent;
    if (trip < best.trip) best = { trip, offset: now + trip / 2 - Date.now() };
  }
  return best.offset;
}

function open(dispatch, getState) {
  if (socket) return;
  socket = io();
  socket.on('room', (room) => dispatch(updated(room)));
  socket.on('suggestion', ({ track, from }) => {
    dispatch(playNext(track));
    dispatch(setNotice(`${from} added ${track.title}`));
  });
  socket.on('disconnect', () => dispatch(wentOffline()));
  // Fires after a dropped connection comes back: step into the same room again.
  socket.io.on('reconnect', () => {
    const code = getState().room.room?.code;
    if (code) dispatch(enterRoom(code));
  });
}

/** Creates a room, or joins one when given a code. Returns the code, or an error message. */
export const enterRoom = (code) => async (dispatch, getState) => {
  open(dispatch, getState);
  try {
    const offset = await clockOffset();
    const { room, error } = await (code ? ask('room:join', code) : ask('room:create'));
    if (error) {
      if (getState().room.room) dispatch(leaveRoom(error));
      return { error };
    }
    dispatch(entered({ room, offset, me: socket.id }));
    return { code: room.code };
  } catch {
    return { error: 'We could not connect to the room. Please try again.' };
  }
};
export const leaveRoom = (notice) => (dispatch) => {
  socket?.close();
  socket = null;
  dispatch(left(notice));
};
export const controlRoom = (state) => () => socket?.connected && socket.emit('room:control', state);
export const suggest = (track) => async (dispatch) => {
  const { error } = await ask('room:suggest', track.id).catch(() => ({ error: 'That did not go through' }));
  dispatch(setNotice(error ?? `${track.title} sent to the host’s queue`));
};
