import mongoose from 'mongoose';

const bookmarkSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    postId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Post',
      required: true,
      index: true,
    },
  },
  { timestamps: true }
);

bookmarkSchema.index({ userId: 1, postId: 1 }, { unique: true });
// Saved-feed cursor pagination, newest saved first
bookmarkSchema.index({ userId: 1, createdAt: -1, _id: -1 });

export const Bookmark = mongoose.model('Bookmark', bookmarkSchema);
