import { createSlice } from '@reduxjs/toolkit';

export const initialPlayer = {
  queue: [], // what will play, in playing order
  original: [], // the same tracks before shuffling
  index: -1,
  playing: false,
  shuffle: false,
  repeat: 'off', // off, all, one
  spotify: null, // a Spotify track open in Spotify's own player
};

/** Mixes everything after the current track. `dice` are random numbers made outside the reducer. */
function mix(queue, index, dice) {
  const rest = queue.slice(index + 1).map((track, i) => [dice[i % dice.length] + i * 1e-9, track]);
  return [...queue.slice(0, index + 1), ...rest.sort((a, b) => a[0] - b[0]).map(([, t]) => t)];
}
const withDice = (payload) => ({ payload, meta: { dice: Array.from({ length: 500 }, Math.random) } });

const slice = createSlice({
  name: 'player',
  initialState: initialPlayer,
  reducers: {
    playFrom: {
      prepare: withDice,
      reducer(state, { payload: { tracks, track }, meta }) {
        if (track.source === 'spotify') {
          state.playing = false;
          state.spotify = track;
          return;
        }
        const playable = tracks.filter((t) => t.source === 'library');
        const at = playable.findIndex((t) => t.id === track.id);
        state.original = playable;
        state.queue = state.shuffle ? mix([playable[at], ...playable.filter((_, i) => i !== at)], 0, meta.dice) : playable;
        state.index = state.shuffle ? 0 : at;
        state.playing = true;
        state.spotify = null;
      },
    },
    setPlaying(state, { payload }) {
      state.playing = payload && state.index >= 0;
      if (state.playing) state.spotify = null;
    },
    next(state) {
      if (state.index + 1 < state.queue.length) state.index += 1;
      else if (state.repeat === 'all') state.index = 0;
      else state.playing = false;
    },
    previous(state) {
      if (state.index > 0) state.index -= 1;
    },
    playNext(state, { payload: track }) {
      if (state.index < 0) return { ...state, queue: [track], original: [track], index: 0, playing: true };
      state.queue.splice(state.index + 1, 0, track);
      state.original.push(track);
      return state;
    },
    toggleShuffle: {
      prepare: withDice,
      reducer(state, { meta }) {
        state.shuffle = !state.shuffle;
        if (state.index < 0) return;
        const current = state.queue[state.index];
        if (state.shuffle) state.queue = mix(state.queue, state.index, meta.dice);
        else {
          state.queue = state.original;
          state.index = state.original.findIndex((t) => t.id === current.id);
        }
      },
    },
    cycleRepeat(state) {
      state.repeat = { off: 'all', all: 'one', one: 'off' }[state.repeat];
    },
    /** Mirrors the host's player while listening in someone's room. */
    follow(state, { payload: { track, playing } }) {
      if (state.queue[state.index]?.id !== track.id) {
        state.queue = [track];
        state.original = [track];
        state.index = 0;
      }
      state.playing = playing;
      state.spotify = null;
    },
    closeSpotify(state) {
      state.spotify = null;
    },
  },
});

export const {
  playFrom, setPlaying, next, previous, playNext, toggleShuffle, cycleRepeat, follow, closeSpotify,
} = slice.actions;
export const playerReducer = slice.reducer;
export const currentTrack = ({ player }) => player.queue[player.index] ?? null;
