import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    owner: { type: mongoose.Types.ObjectId, ref: 'User', required: true, index: true },
    ownerName: String,
    name: { type: String, required: true },
    description: { type: String, default: '' },
    shared: { type: Boolean, default: false, index: true },
    tracks: [{ type: mongoose.Types.ObjectId, ref: 'Track' }],
  },
  { timestamps: true },
);
export const Playlist = mongoose.model('Playlist', schema);

const play = new mongoose.Schema({
  user: { type: mongoose.Types.ObjectId, ref: 'User', required: true },
  track: { type: mongoose.Types.ObjectId, ref: 'Track', required: true },
  at: { type: Date, default: Date.now },
});
play.index({ user: 1, at: -1 });
export const Play = mongoose.model('Play', play);
