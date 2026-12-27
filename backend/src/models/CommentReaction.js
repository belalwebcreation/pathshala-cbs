import mongoose from 'mongoose';
import { REACTION_TYPES } from './Reaction.js';

const commentReactionSchema = new mongoose.Schema(
  {
    commentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Comment',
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
      default: 'like',
    },
  },
  { timestamps: true }
);

commentReactionSchema.index({ commentId: 1, userId: 1 }, { unique: true });

export const CommentReaction = mongoose.model('CommentReaction', commentReactionSchema);
