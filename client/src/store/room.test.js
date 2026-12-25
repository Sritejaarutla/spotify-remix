import { expect, test } from 'vitest';
import { livePosition } from './room.js';

const room = { playing: true, position: 10, at: 1_000_000, track: { duration: 40 } };
test('works out where the song is, even when this computer’s clock is wrong', () => {
  expect(livePosition(room, 0, 1_005_000)).toBe(15);
  expect(livePosition(room, 60_000, 945_000)).toBe(15);
  expect(livePosition({ ...room, playing: false }, 0, 1_005_000)).toBe(10);
  expect(livePosition(room, 0, 2_000_000)).toBe(40);
});
