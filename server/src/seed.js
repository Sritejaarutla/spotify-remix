import { pathToFileURL } from 'node:url';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { library, starterPlaylists } from './catalogue.js';
import { config } from './config.js';
import { Playlist } from './models/Playlist.js';
import { Track } from './models/Track.js';
import { User } from './models/User.js';

/** Adds missing tracks and the house playlists. Safe to run again. */
export async function seed() {
  await Track.bulkWrite(
    library.map((t) => ({ updateOne: { filter: { key: t.key }, update: { $setOnInsert: t }, upsert: true } })),
  );
  // The house account has no password, so nobody can sign in to it.
  const house = await User.findOneAndUpdate(
    { email: 'house@spotify-remix.invalid' },
    { $setOnInsert: { name: 'House' } },
    { upsert: true, returnDocument: 'after' },
  );
  const ids = new Map((await Track.find({ source: 'library' })).map((t) => [t.key, t._id]));
  for (const [name, description, keys] of starterPlaylists) {
    await Playlist.updateOne(
      { owner: house._id, name },
      { $setOnInsert: { description, shared: true, ownerName: house.name, tracks: keys.map((k) => ids.get(k)) } },
      { upsert: true },
    );
  }
  if (config.demo) {
    await User.updateOne(
      { email: 'demo@example.com' },
      { $setOnInsert: { name: 'Demo', passwordHash: await bcrypt.hash('demo-password', 10) } },
      { upsert: true },
    );
  }
}
export const seedIfEmpty = async () => {
  if (!(await Track.estimatedDocumentCount())) await seed();
};

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  await mongoose.connect(config.mongoUri);
  await seed();
  console.log(`Library ready: ${await Track.countDocuments()} tracks`);
  await mongoose.disconnect();
}
