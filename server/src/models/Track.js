import mongoose from 'mongoose';

const schema = new mongoose.Schema({
  source: { type: String, enum: ['library', 'spotify'], default: 'library', index: true },
  key: { type: String, required: true, unique: true }, // library file name, or spotify:<id>
  title: { type: String, required: true },
  artist: { type: String, required: true },
  genre: String,
  moods: [String],
  bpm: Number,
  energy: Number, // 0 to 1
  duration: Number, // seconds
  peaks: [Number], // loudness over time, 0 to 100, for the waveform
  colors: [String],
  image: String,
  plays: { type: Number, default: 0 },
});
schema.methods.toPublic = function () {
  const { id, source, key, title, artist, genre, moods, bpm, duration, peaks, colors, image } = this;
  const track = { id, source, key, title, artist, genre, moods, bpm, duration, peaks, colors, image };
  if (source === 'library') return { ...track, audio: `/media/audio/${key}.mp3` };
  return { ...track, spotifyId: key.slice('spotify:'.length) };
};
export const Track = mongoose.model('Track', schema);
