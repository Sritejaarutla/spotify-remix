import mongoose from 'mongoose';

const schema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    passwordHash: { type: String, select: false },
    tokenVersion: { type: Number, default: 0 },
    likes: [{ type: mongoose.Types.ObjectId, ref: 'Track' }],
  },
  { timestamps: true },
);
schema.methods.toPublic = function () {
  return { id: this.id, name: this.name, email: this.email, likes: this.likes.map(String) };
};
export const User = mongoose.model('User', schema);
