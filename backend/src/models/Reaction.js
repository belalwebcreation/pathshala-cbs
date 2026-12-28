import mongoose from 'mongoose';

export const REACTION_TYPES = ['like', 'love', 'care', 'haha', 'wow', 'sad', 'insightful'];

const reactionSchema = new mongoose.Schema(
  {
    postId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Post',
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: REACTION_TYPES,
      required: true,
    },
  },
  { timestamps: true }
);

// Enforces one active reaction per user per post at the database level
reactionSchema.index({ postId: 1, userId: 1 }, { unique: true });
reactionSchema.index({ postId: 1, createdAt: -1, _id: -1 });

export const Reaction = mongoose.model('Reaction', reactionSchema);
