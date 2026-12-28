import { Comment, MAX_COMMENT_DEPTH } from '../models/Comment.js';
import { CommentReaction } from '../models/CommentReaction.js';
import { Post } from '../models/Post.js';
import { User } from '../models/User.js';
import { UserBlock } from '../models/UserBlock.js';
import { ApiError } from '../utils/ApiError.js';
import {
  MODERATOR_ROLES,
  assertCommentsAllowed,
  getBannedAuthorIds,
  getBlockedIds,
  isModerator,
  loadInteractablePost,
  loadViewablePost,
  normalizeViewer,
} from './feedAccess.service.js';
import { createNotification, extractMentions, notifyMentions } from './notification.service.js';
import { emitToPost } from '../sockets/index.js';
import { decodeCursor, encodeCursor } from '../utils/cursor.js';
import mongoose from 'mongoose';

export { extractMentions };

function snippet(content) {
  const text = String(content || '').trim();
  return text.length > 140 ? `${text.slice(0, 140)}…` : text;
}

function emitComment(postId, comment, viewer) {
  emitToPost(postId, 'post:comment', {
    postId: String(postId),
    comment: {
      id: comment._id,
      postId: comment.postId,
      parentCommentId: comment.parentCommentId || null,
      authorId: comment.authorId,
      authorUsername: viewer?.username || null,
      content: comment.content,
      mentions: comment.mentions || [],
      depth: comment.depth,
      createdAt: comment.createdAt,
    },
  });
}

export const commentService = {
  async listByPost(postId, { page = 1, limit = 20, cursor = null, viewer = null, viewerId = null } = {}) {
    const v = normalizeViewer(viewer || viewerId);
    // Same visibility/block/banned rules as the post detail itself.
    await loadViewablePost(postId, v, { select: 'authorId status visibility' });

    // Hide comments by blocked (both directions) and banned/suspended
    // authors from regular viewers; moderators see everything.
    let hiddenAuthorIds = [];
    if (!isModerator(v)) {
      const [blockedIds, bannedIds] = await Promise.all([
        v ? getBlockedIds(v.id) : Promise.resolve([]),
        getBannedAuthorIds(),
      ]);
      hiddenAuthorIds = [...new Set([...blockedIds, ...bannedIds])].filter(
        (id) => !v || id !== v.id
      );
    }
    const authorFilter = hiddenAuthorIds.length
      ? { authorId: { $nin: hiddenAuthorIds } }
      : {};

    const skip = cursor ? 0 : (page - 1) * limit;
    let cursorCondition = {};
    if (cursor) {
      const [createdAt, id] = decodeCursor(cursor, 2);
      const d = new Date(createdAt);
      if (Number.isNaN(d.getTime()) || !mongoose.isValidObjectId(id)) {
        throw ApiError.badRequest('Invalid pagination cursor', null, 'INVALID_CURSOR');
      }
      cursorCondition = { $or: [{ createdAt: { $gt: d } }, { createdAt: d, _id: { $gt: id } }] };
    }
    const [fetched, total] = await Promise.all([
      Comment.find({ postId, parentCommentId: null, deletedAt: null, ...authorFilter, ...cursorCondition })
        .populate('authorId', 'fullName username avatarUrl')
        .sort({ createdAt: 1, _id: 1 })
        .skip(skip)
        .limit(limit + 1)
        .lean(),
      Comment.countDocuments({ postId, parentCommentId: null, deletedAt: null, ...authorFilter }),
    ]);

    const hasMore = fetched.length > limit;
    const topComments = hasMore ? fetched.slice(0, limit) : fetched;
    const last = topComments[topComments.length - 1];
    const parentIds = topComments.map((c) => c._id);
    const replies = parentIds.length
      ? await Comment.find({ parentCommentId: { $in: parentIds }, deletedAt: null, ...authorFilter })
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
    const liked = v && allIds.length
      ? new Set((await CommentReaction.find({ commentId: { $in: allIds }, userId: v.id }).select('commentId').lean()).map((r) => String(r.commentId)))
      : new Set();
    const items = topComments.map((c) => ({
      ...c,
      likedByMe: liked.has(String(c._id)),
      replies: (replyMap.get(String(c._id)) || []).map((r) => ({ ...r, likedByMe: liked.has(String(r._id)) })),
    }));

    return { items, page, limit, total, hasMore, nextCursor: hasMore && last ? encodeCursor([new Date(last.createdAt).toISOString(), String(last._id)]) : null };
  },

  async createComment(postId, viewer, content) {
    const v = normalizeViewer(viewer);
    const post = await loadInteractablePost(postId, v, {
      select: 'authorId status visibility',
    });
    await assertCommentsAllowed(v);

    const mentions = extractMentions(content);
    const comment = await Comment.create({
      postId,
      authorId: v.id,
      parentCommentId: null,
      depth: 0,
      content,
      mentions,
    });

    await Promise.all([
      Post.updateOne({ _id: postId }, { $inc: { commentCount: 1 } }),
      User.updateOne({ _id: v.id }, { $inc: { 'stats.commentsCount': 1 } }),
    ]);

    emitComment(postId, comment, v);
    const link = `/posts/${postId}`;
    await createNotification({
      recipientId: post.authorId,
      actorId: v.id,
      type: 'comment',
      title: 'আপনার পোস্টে মন্তব্য / New comment on your post',
      body: snippet(content),
      link,
      prefKey: 'inAppComments',
    });
    await notifyMentions({
      mentions,
      actorId: v.id,
      actorName: v.username ? `@${v.username}` : '',
      link,
      excludeIds: [post.authorId],
      snippet: snippet(content),
    });

    return comment;
  },

  async createReply(parentCommentId, viewer, content) {
    const v = normalizeViewer(viewer);
    const parent = await Comment.findOne({ _id: parentCommentId, deletedAt: null }).lean();
    if (!parent) throw ApiError.notFound('Parent comment not found');

    const post = await loadInteractablePost(parent.postId, v, {
      select: 'authorId status visibility',
    });
    await assertCommentsAllowed(v);

    // Cannot reply to someone in a block relationship with you (the post
    // check above already covers the post author; this covers the parent
    // comment author when they differ).
    if (String(parent.authorId) !== v.id && !isModerator(v)) {
      const block = await UserBlock.exists({
        $or: [
          { blockerId: v.id, blockedId: parent.authorId },
          { blockerId: parent.authorId, blockedId: v.id },
        ],
      });
      if (block) throw ApiError.notFound('Parent comment not found');
    }

    const mentions = extractMentions(content);
    const nextDepth = Math.min(MAX_COMMENT_DEPTH, (parent.depth || 0) + 1);
    const reply = await Comment.create({
      postId: parent.postId,
      authorId: v.id,
      parentCommentId: parent._id,
      depth: nextDepth,
      content,
      mentions,
    });

    await Promise.all([
      Comment.updateOne({ _id: parent._id }, { $inc: { replyCount: 1 } }),
      Post.updateOne({ _id: parent.postId }, { $inc: { commentCount: 1 } }),
      User.updateOne({ _id: v.id }, { $inc: { 'stats.commentsCount': 1 } }),
    ]);

    emitComment(parent.postId, reply, v);
    const link = `/posts/${parent.postId}`;
    await createNotification({
      recipientId: parent.authorId,
      actorId: v.id,
      type: 'reply',
      title: 'আপনার মন্তব্যে উত্তর / New reply to your comment',
      body: snippet(content),
      link,
      prefKey: 'inAppComments',
    });
    await notifyMentions({
      mentions,
      actorId: v.id,
      actorName: v.username ? `@${v.username}` : '',
      link,
      excludeIds: [parent.authorId, post.authorId],
      snippet: snippet(content),
    });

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
    await Promise.all([
      Post.updateOne({ _id: comment.postId }, { $inc: { commentCount: -1 } }),
      User.updateOne({ _id: comment.authorId }, { $inc: { 'stats.commentsCount': -1 } }),
      ...(comment.parentCommentId
        ? [Comment.updateOne({ _id: comment.parentCommentId }, { $inc: { replyCount: -1 } })]
        : []),
    ]);
    emitToPost(comment.postId, 'post:comment_deleted', {
      postId: String(comment.postId),
      commentId: String(comment._id),
      parentCommentId: comment.parentCommentId ? String(comment.parentCommentId) : null,
    });
    return { deleted: true };
  },

  async toggleReaction(commentId, viewer, type = 'like') {
    const v = normalizeViewer(viewer);
    const comment = await Comment.findOne({ _id: commentId, deletedAt: null })
      .select('postId authorId')
      .lean();
    if (!comment) throw ApiError.notFound('Comment not found');

    // Must be able to see/interact with the parent post, and not be in a
    // block relationship with the comment author.
    await loadInteractablePost(comment.postId, v, { select: 'authorId status visibility' });
    if (String(comment.authorId) !== v.id && !isModerator(v)) {
      const block = await UserBlock.exists({
        $or: [
          { blockerId: v.id, blockedId: comment.authorId },
          { blockerId: comment.authorId, blockedId: v.id },
        ],
      });
      if (block) throw ApiError.notFound('Comment not found');
    }

    const removed = await CommentReaction.findOneAndDelete({ commentId, userId: v.id });
    if (removed) {
      await Comment.updateOne({ _id: commentId }, { $inc: { reactionCount: -1 } });
      return { reacted: false };
    }

    try {
      await CommentReaction.create({ commentId, userId: v.id, type });
    } catch (err) {
      if (err?.code !== 11000) throw err;
      return { reacted: true, type }; // concurrent insert already counted
    }
    await Comment.updateOne({ _id: commentId }, { $inc: { reactionCount: 1 } });
    return { reacted: true, type };
  },
};
