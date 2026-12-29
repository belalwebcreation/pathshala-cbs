import { MEMBER_STATUS } from '../constants/index.js';
import { Comment, MAX_COMMENT_DEPTH } from '../models/Comment.js';
import { CommentReaction } from '../models/CommentReaction.js';
import { Post } from '../models/Post.js';
import { User } from '../models/User.js';
import { UserBlock } from '../models/UserBlock.js';
import { ApiError } from '../utils/ApiError.js';
import {
  MODERATOR_ROLES,
  assertActiveGroupMember,
  assertCommentsAllowed,
  getBannedAuthorIds,
  getBlockedIds,
  getFollowingIds,
  getGroupMembership,
  groupViewerFlags,
  groupVisibilityConditionForViewer,
  isActiveGroupAdmin,
  hiddenAuthorConditions,
  isModerator,
  loadInteractablePost,
  privateGroupMemberIdsAmong,
  loadViewablePost,
  normalizeViewer,
  recordGroupModerationDelete,
  resolveGroupDeletePermission,
  visibilityCondition,
} from './feedAccess.service.js';
import { CommunityGroup } from '../models/CommunityGroup.js';
import { CommunityGroupMember } from '../models/CommunityGroupMember.js';
import { createNotification, extractMentions, notifyMentions } from './notification.service.js';
import { adjustReactionsReceived } from './userStats.service.js';
import { emitToPost } from '../sockets/index.js';
import { decodeCursor, encodeCursor, keysetCondition } from '../utils/cursor.js';
import mongoose from 'mongoose';

export { extractMentions };

function snippet(content) {
  const text = String(content || '').trim();
  return text.length > 140 ? `${text.slice(0, 140)}…` : text;
}

/**
 * Emit a new comment/reply to the post room with the author populated
 * (same authorId object shape as listByPost), so clients can render
 * name/avatar immediately instead of a bare id. Populating the doc
 * also makes the HTTP response carry the populated author. Falls back
 * to a user lookup when populate is unavailable/fails.
 */
async function emitComment(postId, comment, viewer, events = ['post:comment']) {
  const rawAuthorId = comment.authorId?._id || comment.authorId;
  let author = null;
  if (typeof comment.populate === 'function') {
    try {
      await comment.populate('authorId', 'fullName username avatarUrl');
      if (comment.authorId && typeof comment.authorId === 'object') {
        author = comment.authorId;
      }
    } catch { /* fall through to the lookup below */ }
  }
  if (!author) {
    author = await User.findById(rawAuthorId)
      .select('fullName username avatarUrl')
      .lean()
      .catch(() => null);
  }
  const authorPayload = {
    _id: rawAuthorId,
    fullName: author?.fullName || null,
    username: author?.username || viewer?.username || null,
    avatarUrl: author?.avatarUrl || null,
  };
  const payload = {
    postId: String(postId),
    commentId: String(comment._id),
    comment: {
      id: comment._id,
      _id: comment._id,
      postId: comment.postId,
      parentCommentId: comment.parentCommentId || null,
      authorId: authorPayload,
      author: authorPayload,
      authorUsername: authorPayload.username,
      content: comment.content,
      mentions: comment.mentions || [],
      depth: comment.depth,
      reactionCount: comment.reactionCount || 0,
      replyCount: comment.replyCount || 0,
      editedAt: comment.editedAt || null,
      createdAt: comment.createdAt,
    },
  };
  for (const event of events) emitToPost(postId, event, payload);
}

/**
 * Soft-delete a comment AND every live descendant reply, keeping counts
 * exact: post commentCount drops by 1 + replies, each author's
 * commentsCount drops by their own deleted comments, and a deleted
 * reply still decrements its parent's replyCount by 1. Shared by
 * commentService.deleteComment and admin moderateComment('remove').
 * Returns { deletedCount, deletedIds, deletedReplyIds }.
 */
export async function softDeleteCommentTree(comment, now = new Date()) {
  const seen = new Set([String(comment._id)]);
  const descendants = [];
  let frontier = [comment._id];
  while (frontier.length) {
    const rows = await Comment.find({
      parentCommentId: { $in: frontier },
      deletedAt: null,
    })
      .select('_id authorId parentCommentId')
      .lean();
    const fresh = rows.filter((r) => !seen.has(String(r._id)));
    for (const row of fresh) seen.add(String(row._id));
    descendants.push(...fresh);
    frontier = fresh.map((r) => r._id);
  }

  if (descendants.length) {
    await Comment.updateMany(
      { _id: { $in: descendants.map((d) => d._id) }, deletedAt: null },
      { $set: { deletedAt: now } }
    );
  }
  comment.deletedAt = now;
  if (typeof comment.save === 'function') {
    await comment.save();
  } else {
    await Comment.updateOne({ _id: comment._id }, { $set: { deletedAt: now } });
  }

  const deleted = [comment, ...descendants];
  const byAuthor = new Map();
  for (const row of deleted) {
    const key = String(row.authorId?._id || row.authorId);
    byAuthor.set(key, (byAuthor.get(key) || 0) + 1);
  }
  // Reactions on the deleted comments stop counting toward each
  // author's stats.reactionsReceived (self-reactions never counted).
  const authorByCommentId = new Map(
    deleted.map((row) => [String(row._id), String(row.authorId?._id || row.authorId)])
  );
  const reactionRows = await CommentReaction.find({
    commentId: { $in: deleted.map((row) => row._id) },
  })
    .select('commentId userId')
    .lean();
  const reactionsByAuthor = new Map();
  for (const row of reactionRows) {
    const authorId = authorByCommentId.get(String(row.commentId));
    if (!authorId || String(row.userId) === authorId) continue;
    reactionsByAuthor.set(authorId, (reactionsByAuthor.get(authorId) || 0) + 1);
  }

  await Promise.all([
    Post.updateOne(
      { _id: comment.postId },
      { $inc: { commentCount: -deleted.length } }
    ),
    ...[...reactionsByAuthor].map(([authorId, count]) =>
      adjustReactionsReceived(authorId, -count)
    ),
    ...[...byAuthor].map(([authorId, count]) =>
      User.updateOne({ _id: authorId }, { $inc: { 'stats.commentsCount': -count } })
    ),
    ...(comment.parentCommentId
      ? [Comment.updateOne({ _id: comment.parentCommentId }, { $inc: { replyCount: -1 } })]
      : []),
  ]);

  return {
    deletedCount: deleted.length,
    deletedIds: deleted.map((d) => String(d._id)),
    deletedReplyIds: descendants.map((d) => String(d._id)),
  };
}

/**
 * Rewrite a post-field condition from feedAccess (visibilityCondition /
 * hiddenAuthorConditions, which speak in bare post fields and string ids)
 * into an aggregation $match on the joined `post` document, converting
 * author ids to ObjectIds (aggregations do not cast string ids).
 */
function joinedPostCondition(cond) {
  if (Array.isArray(cond)) return cond.map(joinedPostCondition);
  if (!cond || typeof cond !== 'object') return cond;
  const out = {};
  for (const [key, value] of Object.entries(cond)) {
    if (key === '$or' || key === '$and') {
      out[key] = value.map(joinedPostCondition);
    } else if (key === 'visibility') {
      out['post.visibility'] = value;
    } else if (key === 'groupId') {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const ops = {};
        for (const [op, ids] of Object.entries(value)) {
          ops[op] = Array.isArray(ids)
            ? ids.map((id) => new mongoose.Types.ObjectId(String(id)))
            : new mongoose.Types.ObjectId(String(ids));
        }
        out['post.groupId'] = ops;
      } else {
        out['post.groupId'] = value;
      }
    } else if (key === 'authorId') {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        const ops = {};
        for (const [op, ids] of Object.entries(value)) {
          ops[op] = Array.isArray(ids)
            ? ids.map((id) => new mongoose.Types.ObjectId(String(id)))
            : new mongoose.Types.ObjectId(String(ids));
        }
        out['post.authorId'] = ops;
      } else {
        out['post.authorId'] = new mongoose.Types.ObjectId(String(value));
      }
    } else {
      // e.g. groupPrivacy from groupVisibilityConditionForViewer
      out[`post.${key}`] = value;
    }
  }
  return out;
}

/** Reactions on one comment that count toward the author's profile
 *  stat (everyone's except the author's own). Used on admin restore. */
export async function countableCommentReactions(commentId, authorId) {
  return CommentReaction.countDocuments({
    commentId,
    userId: { $ne: authorId },
  });
}

async function parentPostGroupId(comment) {
  const post = await Post.findById(comment.postId).select('groupId').lean();
  return post?.groupId ? String(post.groupId._id || post.groupId) : null;
}

export const commentService = {
  /**
   * One author's comments (top-level and replies), newest first, for
   * GET /users/:id/comments (:id may also be a username, like the public
   * profile). Paginated by page/limit or keyset cursor.
   *
   * Visibility/block rules mirror the feed: a banned/suspended author, or
   * an author in a block relationship with the viewer, is a 404 for
   * regular viewers. Comments on posts the viewer may not see (draft,
   * members/followers visibility, blocked/banned post author, deleted
   * post) are excluded. The author themself and moderators see comments
   * on every non-deleted post, drafts included.
   */
  async listByAuthor(authorIdOrUsername, { page = 1, limit = 20, cursor = null, viewer = null } = {}) {
    const v = normalizeViewer(viewer);
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
    const safePage = Math.max(1, Number(page) || 1);

    const isId = mongoose.isValidObjectId(authorIdOrUsername);
    const target = await User.findOne(
      isId
        ? { _id: authorIdOrUsername, deletedAt: null }
        : { username: String(authorIdOrUsername).toLowerCase(), deletedAt: null }
    )
      .select('fullName username avatarUrl role status')
      .lean();
    if (!target) throw ApiError.notFound('Member not found', 'MEMBER_NOT_FOUND');

    const self = Boolean(v && v.id === String(target._id));
    const mod = isModerator(v);
    if (!self && !mod) {
      if (
        target.status === MEMBER_STATUS.BANNED ||
        target.status === MEMBER_STATUS.SUSPENDED
      ) {
        throw ApiError.notFound('Member not found', 'MEMBER_NOT_FOUND');
      }
      if (v) {
        const block = await UserBlock.exists({
          $or: [
            { blockerId: v.id, blockedId: target._id },
            { blockerId: target._id, blockedId: v.id },
          ],
        });
        if (block) throw ApiError.notFound('Member not found', 'MEMBER_NOT_FOUND');
      }
    }

    // Validate the cursor before any further queries so a bad cursor
    // fails fast instead of after the visibility lookups.
    let cursorCondition = {};
    if (cursor) {
      const [createdAt, id] = decodeCursor(cursor, 2);
      const date = new Date(createdAt);
      if (Number.isNaN(date.getTime()) || !mongoose.isValidObjectId(id)) {
        throw ApiError.badRequest('Invalid pagination cursor', null, 'INVALID_CURSOR');
      }
      cursorCondition = keysetCondition(
        ['createdAt', '_id'],
        [date, new mongoose.Types.ObjectId(id)]
      );
    }

    const postMatch = { 'post.deletedAt': null };
    if (!self && !mod) {
      const followingIds = v ? await getFollowingIds(v.id) : [];
      postMatch['post.status'] = 'published';
      Object.assign(postMatch, joinedPostCondition(visibilityCondition(v, followingIds)));
      // Comments on private-group posts the viewer cannot see are
      // excluded from profile comment lists as well.
      postMatch.$and = [
        joinedPostCondition(await groupVisibilityConditionForViewer(v)),
      ];
      for (const cond of await hiddenAuthorConditions(v)) {
        Object.assign(postMatch, joinedPostCondition(cond));
      }
    }

    const commentMatch = {
      authorId: new mongoose.Types.ObjectId(String(target._id)),
      deletedAt: null,
      ...cursorCondition,
    };

    const [result] = await Comment.aggregate([
      { $match: commentMatch },
      {
        $lookup: {
          from: 'posts',
          localField: 'postId',
          foreignField: '_id',
          as: 'post',
        },
      },
      { $unwind: '$post' },
      { $match: postMatch },
      { $sort: { createdAt: -1, _id: -1 } },
      {
        $facet: {
          items: [
            { $skip: cursor ? 0 : (safePage - 1) * safeLimit },
            { $limit: safeLimit + 1 },
            // Resolve the parent post's author for just this page of
            // rows, so the profile can show "post by <name>".
            {
              $lookup: {
                from: 'users',
                localField: 'post.authorId',
                foreignField: '_id',
                as: 'postAuthorRow',
              },
            },
            {
              $project: {
                content: 1,
                mentions: 1,
                depth: 1,
                parentCommentId: 1,
                postId: 1,
                reactionCount: 1,
                replyCount: 1,
                editedAt: 1,
                createdAt: 1,
                updatedAt: 1,
                postAuthorId: '$post.authorId',
                postAuthor: {
                  $let: {
                    vars: { u: { $arrayElemAt: ['$postAuthorRow', 0] } },
                    in: {
                      $cond: [
                        '$$u',
                        {
                          _id: '$$u._id',
                          fullName: '$$u.fullName',
                          username: '$$u.username',
                          avatarUrl: '$$u.avatarUrl',
                        },
                        null,
                      ],
                    },
                  },
                },
                postContent: { $substrCP: ['$post.content', 0, 280] },
                postCategory: '$post.category',
                postType: '$post.postType',
                postVisibility: '$post.visibility',
                postStatus: '$post.status',
                postCreatedAt: '$post.createdAt',
              },
            },
          ],
          // Cursor pages already know hasMore from limit+1; counting the
          // whole filtered set on every scroll page is wasted work.
          ...(cursor ? {} : { total: [{ $count: 'count' }] }),
        },
      },
    ]);

    const fetched = result?.items || [];
    const total = cursor ? null : result?.total?.[0]?.count || 0;
    const hasMore = fetched.length > safeLimit;
    const rows = hasMore ? fetched.slice(0, safeLimit) : fetched;
    const last = rows[rows.length - 1];

    const liked = v && rows.length
      ? new Set(
          (await CommentReaction.find({ commentId: { $in: rows.map((r) => r._id) }, userId: v.id })
            .select('commentId')
            .lean()).map((r) => String(r.commentId))
        )
      : new Set();
    const author = {
      _id: target._id,
      fullName: target.fullName || null,
      username: target.username || null,
      avatarUrl: target.avatarUrl || null,
    };
    const items = rows.map((r) => {
      const {
        postAuthorId, postAuthor, postContent, postCategory, postType,
        postVisibility, postStatus, postCreatedAt, ...comment
      } = r;
      return {
        ...comment,
        authorId: author,
        author,
        likedByMe: liked.has(String(r._id)),
        post: {
          _id: r.postId,
          id: r.postId,
          // Populated author object when the lookup found the user;
          // the raw id otherwise (deleted author).
          authorId: postAuthor || postAuthorId,
          author: postAuthor || null,
          content: postContent,
          category: postCategory,
          postType,
          visibility: postVisibility,
          status: postStatus,
          createdAt: postCreatedAt,
        },
      };
    });

    return {
      items,
      page: safePage,
      limit: safeLimit,
      total,
      hasMore,
      nextCursor: hasMore && last
        ? encodeCursor([new Date(last.createdAt).toISOString(), String(last._id)])
        : null,
    };
  },

  async listByPost(postId, { page = 1, limit = 20, cursor = null, viewer = null, viewerId = null } = {}) {
    const v = normalizeViewer(viewer || viewerId);
    // Same visibility/block/banned rules as the post detail itself.
    const post = await loadViewablePost(postId, v, { select: 'authorId status visibility' });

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
      // Cursor mode: hasMore comes from the extra row; skip the count.
      cursor
        ? Promise.resolve(null)
        : Comment.countDocuments({ postId, parentCommentId: null, deletedAt: null, ...authorFilter }),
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

    // Delete/moderation flags per comment (same hierarchy as posts):
    // own comment always deletable, site moderators override, group
    // owner/admin/moderator only above the comment author's rank.
    const groupId = post?.groupId ? String(post.groupId._id || post.groupId) : null;
    let group = null;
    let viewerMembership = null;
    const authorMembershipByUser = new Map();
    if (groupId && allIds.length) {
      const authorIds = [
        ...new Set(
          [...topComments, ...replies].map((c) =>
            String(c.authorId?._id || c.authorId)
          )
        ),
      ];
      const [groupRow, viewerRow, authorRows] = await Promise.all([
        CommunityGroup.findById(groupId).select('slug name privacy owner').lean(),
        v ? getGroupMembership(groupId, v.id) : Promise.resolve(null),
        CommunityGroupMember.find({ group: groupId, user: { $in: authorIds } })
          .select('user role status')
          .lean(),
      ]);
      group = groupRow;
      viewerMembership = viewerRow;
      for (const row of authorRows) {
        authorMembershipByUser.set(String(row.user?._id || row.user), row);
      }
    }
    const flagsFor = (c) => {
      const authorId = String(c.authorId?._id || c.authorId);
      if (!groupId) {
        return {
          viewerGroupRole: null,
          viewerGroupStatus: null,
          viewerIsGroupMember: false,
          canModerate: isModerator(v),
          canDelete: Boolean(v && (authorId === v.id || isModerator(v))),
        };
      }
      return groupViewerFlags({
        viewer: v,
        authorId,
        viewerMembership,
        authorMembership: authorMembershipByUser.get(authorId) || null,
        group,
      });
    };
    const items = topComments.map((c) => ({
      ...c,
      likedByMe: liked.has(String(c._id)),
      ...flagsFor(c),
      replies: (replyMap.get(String(c._id)) || []).map((r) => ({
        ...r,
        likedByMe: liked.has(String(r._id)),
        ...flagsFor(r),
      })),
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

    await emitComment(postId, comment, v);
    const link = `/posts/${postId}`;
    const authorGroupMembers = await privateGroupMemberIdsAmong(post.groupId, [post.authorId]);
    if (!authorGroupMembers || authorGroupMembers.has(String(post.authorId))) {
      await createNotification({
        recipientId: post.authorId,
        actorId: v.id,
        type: 'comment',
        title: 'আপনার পোস্টে মন্তব্য / New comment on your post',
        body: snippet(content),
        link,
        idempotencyKey: `comment:${comment._id}`,
      });
    }
    await notifyMentions({
      mentions,
      actorId: v.id,
      actorName: v.username ? `@${v.username}` : '',
      link,
      excludeIds: [post.authorId],
      snippet: snippet(content),
      idempotencyKey: `comment:${comment._id}`,
      groupId: post.groupId || null,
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

    await emitComment(parent.postId, reply, v);
    const link = `/posts/${parent.postId}`;
    const parentGroupMembers = await privateGroupMemberIdsAmong(post.groupId, [parent.authorId]);
    if (!parentGroupMembers || parentGroupMembers.has(String(parent.authorId))) {
      await createNotification({
        recipientId: parent.authorId,
        actorId: v.id,
        type: 'reply',
        title: 'আপনার মন্তব্যে উত্তর / New reply to your comment',
        body: snippet(content),
        link,
        idempotencyKey: `reply:${reply._id}`,
      });
    }
    await notifyMentions({
      mentions,
      actorId: v.id,
      actorName: v.username ? `@${v.username}` : '',
      link,
      excludeIds: [parent.authorId, post.authorId],
      snippet: snippet(content),
      idempotencyKey: `reply:${reply._id}`,
      groupId: post.groupId || null,
    });

    return reply;
  },

  async updateComment(commentId, user, content) {
    const comment = await Comment.findOne({ _id: commentId, deletedAt: null });
    if (!comment) throw ApiError.notFound('Comment not found');

    if (String(comment.authorId) !== String(user.id) && !MODERATOR_ROLES.has(user.role)) {
      throw ApiError.forbidden('Only the author or a moderator can edit this comment');
    }
    // Same community switch as create/reply (moderators exempt inside).
    await assertCommentsAllowed(user);
    // Banned/removed/pending author cannot edit their comment on a
    // group post (site moderators exempt).
    if (!MODERATOR_ROLES.has(user.role)) {
      const groupId = await parentPostGroupId(comment);
      if (groupId) await assertActiveGroupMember(groupId, user.id);
    }

    comment.content = content;
    comment.mentions = extractMentions(content);
    comment.editedAt = new Date();
    await comment.save();
    // Realtime edit for everyone in the post room; both the namespaced
    // name (post:comment / post:comment_deleted convention) and the plain
    // comment_updated alias carry the identical, idempotent payload.
    await emitComment(comment.postId, comment, normalizeViewer(user), [
      'post:comment_updated',
      'comment_updated',
    ]);
    return comment;
  },

  async deleteComment(commentId, user) {
    const comment = await Comment.findOne({ _id: commentId, deletedAt: null });
    if (!comment) throw ApiError.notFound('Comment not found');

    // Authors may always delete their OWN comment — including on a
    // group post after leaving / being removed / being banned (edit
    // stays blocked). Someone else's group comment: site moderators
    // keep their override; group owner/admin/moderator only when
    // ranked strictly above the comment author (owner > admin >
    // moderator > member).
    const groupId = await parentPostGroupId(comment);
    let moderation = null;
    if (groupId) {
      const permission = await resolveGroupDeletePermission({
        groupId,
        actor: user,
        authorId: comment.authorId,
      });
      if (!permission.allowed) {
        if (isActiveGroupAdmin(permission.actorMembership)) {
          throw ApiError.forbidden(
            'You cannot delete a comment by a group member with an equal or higher role',
            'GROUP_ROLE_HIERARCHY'
          );
        }
        throw ApiError.forbidden('Only the author or a moderator can delete this comment');
      }
      if (permission.via !== 'author') moderation = permission;
    } else if (
      String(comment.authorId) !== String(user.id) &&
      !MODERATOR_ROLES.has(user.role)
    ) {
      throw ApiError.forbidden('Only the author or a moderator can delete this comment');
    }

    // Parent delete cascades to its replies; counts drop by 1 + replies.
    const { deletedCount, deletedIds, deletedReplyIds } =
      await softDeleteCommentTree(comment);
    emitToPost(comment.postId, 'post:comment_deleted', {
      postId: String(comment.postId),
      commentId: String(comment._id),
      parentCommentId: comment.parentCommentId ? String(comment.parentCommentId) : null,
      deletedCount,
      deletedCommentIds: deletedIds,
      deletedReplyIds,
    });
    if (moderation) {
      await recordGroupModerationDelete({
        actor: user,
        via: moderation.via,
        actorGroupRole: moderation.actorMembership?.role || null,
        targetType: 'comment',
        targetId: comment._id,
        targetAuthorId: comment.authorId,
        targetAuthorGroupRole: moderation.authorMembership?.role || null,
        groupId,
        groupSlug: moderation.group?.slug || null,
      });
    }
    return { deleted: true, deletedCount, deletedReplyIds };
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
      await adjustReactionsReceived(comment.authorId, -1, v.id);
      return { reacted: false };
    }

    try {
      await CommentReaction.create({ commentId, userId: v.id, type });
    } catch (err) {
      if (err?.code !== 11000) throw err;
      return { reacted: true, type }; // concurrent insert already counted
    }
    await Comment.updateOne({ _id: commentId }, { $inc: { reactionCount: 1 } });
    await adjustReactionsReceived(comment.authorId, 1, v.id);
    return { reacted: true, type };
  },
};
