import { configureStore } from '@reduxjs/toolkit';
import { api } from './api.js';
import { playerReducer } from './player.js';
import { roomReducer } from './room.js';

export const store = configureStore({
  reducer: { [api.reducerPath]: api.reducer, player: playerReducer, room: roomReducer },
  middleware: (defaults) => defaults().concat(api.middleware),
});
