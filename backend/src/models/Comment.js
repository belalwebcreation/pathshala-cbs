import mongoose from 'mongoose';

export const MAX_COMMENT_DEPTH = 2;

const commentSchema = new mongoose.Schema(
  {
    postId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Post',
      required: true,
      index: true,
    },
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    parentCommentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Comment',
      default: null,
      index: true,
    },
    depth: {
      type: Number,
      default: 0,
      min: 0,
      max: MAX_COMMENT_DEPTH,
    },
    content: {
      type: String,
      required: true,
      trim: true,
      maxlength: 2000,
    },
    mentions: {
      type: [String],
      default: [],
    },
    reactionCount: { type: Number, default: 0, min: 0 },
    replyCount: { type: Number, default: 0, min: 0 },
    editedAt: { type: Date, default: null },
    deletedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true }
);

commentSchema.index({ postId: 1, parentCommentId: 1, deletedAt: 1, createdAt: 1 });
// Author comment listing (GET /users/:id/comments), newest first
commentSchema.index({ authorId: 1, deletedAt: 1, createdAt: -1, _id: -1 });

export const Comment = mongoose.model('Comment', commentSchema);
