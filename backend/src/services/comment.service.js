import { ROLES } from '../constants/index.js';
import { Comment, MAX_COMMENT_DEPTH } from '../models/Comment.js';
import { CommentReaction } from '../models/CommentReaction.js';
import { Post } from '../models/Post.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';

const MODERATOR_ROLES = new Set([
  ROLES.SUPER_ADMIN,
  ROLES.ADMIN,
  ROLES.MODERATOR,
  ROLES.CONTENT_MODERATOR,
]);

function extractMentions(text) {
  const matches = String(text).match(/@([a-zA-Z0-9._-]{3,30})/g) || [];
  return [...new Set(matches.map((m) => m.slice(1).toLowerCase()))].slice(0, 10);
}

export const commentService = {
  async listByPost(postId, { page = 1, limit = 20, viewerId = null }) {
    const skip = (page - 1) * limit;
    const [topComments, total] = await Promise.all([
      Comment.find({ postId, parentCommentId: null, deletedAt: null })
        .populate('authorId', 'fullName username avatarUrl')
        .sort({ createdAt: 1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Comment.countDocuments({ postId, parentCommentId: null, deletedAt: null }),
    ]);

    const parentIds = topComments.map((c) => c._id);
    const replies = parentIds.length
      ? await Comment.find({ parentCommentId: { $in: parentIds }, deletedAt: null })
          .populate('authorId', 'fullName username avatarUrl')
          .sort({ createdAt: 1 })
          .lean()
      : [];

    const replyMap = new Map();
    for (const r of replies) {
      const key = String(r.parentCommentId);
      if (!replyMap.has(key)) replyMap.set(key, []);
      replyMap.get(key).push(r);
    }

    const allIds = [...topComments, ...replies].map((c) => c._id);
    const liked = viewerId && allIds.length
      ? new Set((await CommentReaction.find({ commentId: { $in: allIds }, userId: viewerId }).select('commentId').lean()).map((r) => String(r.commentId)))
      : new Set();
    const items = topComments.map((c) => ({
      ...c,
      likedByMe: liked.has(String(c._id)),
      replies: (replyMap.get(String(c._id)) || []).map((r) => ({ ...r, likedByMe: liked.has(String(r._id)) })),
    }));

    return { items, page, limit, total, hasMore: skip + topComments.length < total };
  },

  async createComment(postId, authorId, content) {
    const postExists = await Post.exists({ _id: postId, deletedAt: null });
    if (!postExists) throw ApiError.notFound('Post not found');

    const comment = await Comment.create({
      postId,
      authorId,
      parentCommentId: null,
      depth: 0,
      content,
      mentions: extractMentions(content),
    });

    await Promise.all([
      Post.updateOne({ _id: postId }, { $inc: { commentCount: 1 } }),
      User.updateOne({ _id: authorId }, { $inc: { 'stats.commentsCount': 1 } }),
    ]);

    return comment;
  },

  async createReply(parentCommentId, authorId, content) {
    const parent = await Comment.findOne({ _id: parentCommentId, deletedAt: null }).lean();
    if (!parent) throw ApiError.notFound('Parent comment not found');

    const nextDepth = Math.min(MAX_COMMENT_DEPTH, (parent.depth || 0) + 1);
    const reply = await Comment.create({
      postId: parent.postId,
      authorId,
      parentCommentId: parent._id,
      depth: nextDepth,
      content,
      mentions: extractMentions(content),
    });

    await Promise.all([
      Comment.updateOne({ _id: parent._id }, { $inc: { replyCount: 1 } }),
      Post.updateOne({ _id: parent.postId }, { $inc: { commentCount: 1 } }),
      User.updateOne({ _id: authorId }, { $inc: { 'stats.commentsCount': 1 } }),
    ]);

    return reply;
  },

  async updateComment(commentId, user, content) {
    const comment = await Comment.findOne({ _id: commentId, deletedAt: null });
    if (!comment) throw ApiError.notFound('Comment not found');

    if (String(comment.authorId) !== String(user.id) && !MODERATOR_ROLES.has(user.role)) {
      throw ApiError.forbidden('Only the author or a moderator can edit this comment');
    }

    comment.content = content;
    comment.mentions = extractMentions(content);
    comment.editedAt = new Date();
    await comment.save();
    return comment;
  },

  async deleteComment(commentId, user) {
    const comment = await Comment.findOne({ _id: commentId, deletedAt: null });
    if (!comment) throw ApiError.notFound('Comment not found');

    if (String(comment.authorId) !== String(user.id) && !MODERATOR_ROLES.has(user.role)) {
      throw ApiError.forbidden('Only the author or a moderator can delete this comment');
    }

    comment.deletedAt = new Date();
    await comment.save();
    await Post.updateOne({ _id: comment.postId }, { $inc: { commentCount: -1 } });
    if (comment.parentCommentId) {
      await Comment.updateOne({ _id: comment.parentCommentId }, { $inc: { replyCount: -1 } });
    }
    return { deleted: true };
  },

  async toggleReaction(commentId, userId, type = 'like') {
    const exists = await Comment.exists({ _id: commentId, deletedAt: null });
    if (!exists) throw ApiError.notFound('Comment not found');

    const removed = await CommentReaction.findOneAndDelete({ commentId, userId });
    if (removed) {
      await Comment.updateOne({ _id: commentId }, { $inc: { reactionCount: -1 } });
      return { reacted: false };
    }

    await CommentReaction.create({ commentId, userId, type });
    await Comment.updateOne({ _id: commentId }, { $inc: { reactionCount: 1 } });
    return { reacted: true, type };
  },
};
