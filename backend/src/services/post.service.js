import mongoose from 'mongoose';
import { MEMBER_STATUS } from '../constants/index.js';
import { Bookmark } from '../models/Bookmark.js';
import { CommunityGroup } from '../models/CommunityGroup.js';
import { CommunityGroupMember } from '../models/CommunityGroupMember.js';
import { Follow } from '../models/Follow.js';
import { Post } from '../models/Post.js';
import { PostMedia } from '../models/PostMedia.js';
import { cloudinaryProvider } from '../integrations/storage/CloudinaryStorageProvider.js';
import { Reaction } from '../models/Reaction.js';
import { User } from '../models/User.js';
import { UserBlock } from '../models/UserBlock.js';
import { ApiError } from '../utils/ApiError.js';
import { decodeCursor, encodeCursor, keysetCondition } from '../utils/cursor.js';
import {
  MODERATOR_ROLES,
  assertActiveGroupMember,
  assertCanViewPost,
  assertImageCountAllowed,
  assertPostingAllowed,
  getFollowingIds,
  getGroupMembership,
  groupViewerFlags,
  groupVisibilityConditionForViewer,
  hiddenAuthorConditions,
  isActiveGroupAdmin,
  loadInteractablePost,
  loadViewablePost,
  normalizeViewer,
  privateGroupMemberIdsAmong,
  recordGroupModerationDelete,
  resolveGroupDeletePermission,
  visibilityCondition,
} from './feedAccess.service.js';
import { createNotification } from './notification.service.js';
import { adjustReactionsReceived } from './userStats.service.js';
import { emitToPost, emitToUsers, getOnlineUsers } from '../sockets/index.js';
import { logger } from '../utils/logger.js';

const authorIdString = (post) =>
  post?.authorId ? String(post.authorId._id || post.authorId) : null;
const groupIdString = (post) =>
  post?.groupId ? String(post.groupId._id || post.groupId) : null;

/**
 * Group context for post payloads, batched (3 queries total, only
 * when a group post is present): the group summary clients need for
 * a Join button on public-group posts, plus the viewer's membership
 * and each author's membership for canDelete/canModerate. Returns a
 * Map postId -> { group, viewerGroupRole, viewerGroupStatus,
 * viewerIsGroupMember, canDelete, canModerate }.
 */
async function groupContextByPostId(list, viewer) {
  const v = normalizeViewer(viewer);
  const groupPosts = list.filter((p) => groupIdString(p));
  const context = new Map();
  if (!groupPosts.length) return context;
  const groupIds = [...new Set(groupPosts.map(groupIdString))];
  const authorIds = [...new Set(groupPosts.map(authorIdString).filter(Boolean))];
  const [groups, viewerMemberships, authorMemberships] = await Promise.all([
    CommunityGroup.find({ _id: { $in: groupIds } })
      .select('slug name privacy owner')
      .lean(),
    v
      ? CommunityGroupMember.find({ group: { $in: groupIds }, user: v.id })
          .select('group role status')
          .lean()
      : Promise.resolve([]),
    authorIds.length
      ? CommunityGroupMember.find({ group: { $in: groupIds }, user: { $in: authorIds } })
          .select('group user role status')
          .lean()
      : Promise.resolve([]),
  ]);
  const groupById = new Map(groups.map((g) => [String(g._id), g]));
  const viewerByGroup = new Map(
    viewerMemberships.map((m) => [String(m.group?._id || m.group), m])
  );
  const authorByGroupUser = new Map(
    authorMemberships.map((m) => [
      `${String(m.group?._id || m.group)}:${String(m.user?._id || m.user)}`,
      m,
    ])
  );
  for (const post of groupPosts) {
    const groupId = groupIdString(post);
    const group = groupById.get(groupId) || null;
    const authorId = authorIdString(post);
    context.set(String(post._id), {
      group: group
        ? {
            id: String(group._id),
            slug: group.slug,
            name: group.name,
            privacy: group.privacy,
          }
        : { id: groupId, slug: null, name: null, privacy: post.groupPrivacy || null },
      ...groupViewerFlags({
        viewer: v,
        authorId,
        viewerMembership: viewerByGroup.get(groupId) || null,
        authorMembership: authorByGroupUser.get(`${groupId}:${authorId}`) || null,
        group,
      }),
    });
  }
  return context;
}

/**
 * Attach viewer state to post payloads: myReaction/isBookmarked plus
 * group context. Every post carries group (null for main-feed posts),
 * viewerGroupRole, viewerGroupStatus, viewerIsGroupMember,
 * canDelete and canModerate, so clients never guess membership or
 * moderation rights. `viewer` may be a viewer object ({id, role}) or
 * a bare id (site-moderator canDelete then needs the object form).
 */
export async function withViewerState(posts, viewer) {
  const list = Array.isArray(posts) ? posts : [posts];
  const v = normalizeViewer(viewer);
  const groupContext = await groupContextByPostId(list, v);
  const decorate = (p, extra) => {
    const groupFields = groupContext.get(String(p._id)) || {
      group: null,
      viewerGroupRole: null,
      viewerGroupStatus: null,
      viewerIsGroupMember: false,
      canModerate: Boolean(v && MODERATOR_ROLES.has(v.role)),
      canDelete: Boolean(
        v && (authorIdString(p) === v.id || MODERATOR_ROLES.has(v.role))
      ),
    };
    return { ...withMedia(p), ...groupFields, ...extra };
  };
  if (!v || !list.length) {
    return list.map((p) => decorate(p, { myReaction: null, isBookmarked: false }));
  }
  const ids = list.map((p) => p._id);
  const [reactions, bookmarks] = await Promise.all([
    Reaction.find({ postId: { $in: ids }, userId: v.id }).select('postId type').lean(),
    Bookmark.find({ postId: { $in: ids }, userId: v.id }).select('postId').lean(),
  ]);
  const rMap = new Map(reactions.map((r) => [String(r.postId), r.type]));
  const bSet = new Set(bookmarks.map((b) => String(b.postId)));
  return list.map((p) =>
    decorate(p, {
      myReaction: rMap.get(String(p._id)) || null,
      isBookmarked: bSet.has(String(p._id)),
    })
  );
}
function withMedia(post) {
  if (!post) return post;
  const media = (post.mediaIds || [])
    .filter((m) => m && typeof m === 'object' && m.url)
    .map((m) => ({ id: m._id, url: m.url, publicId: m.providerFileId, alt: m.alt || '', width: m.width, height: m.height }));
  return { ...post, media, mediaIds: (post.mediaIds || []).map((m) => (m && m._id ? m._id : m)) };
}

function mediaShape(doc) {
  return {
    id: doc._id, url: doc.url, publicId: doc.providerFileId,
    alt: doc.alt || '', width: doc.width, height: doc.height,
  };
}

/** Reactions on a post that count toward the author's profile stat
 *  (everyone's except the author's own). */
async function countablePostReactions(post) {
  return Reaction.countDocuments({
    postId: post._id,
    userId: { $ne: post.authorId },
  });
}

// Sort keys per feed. _id is the tiebreaker so keyset pagination is stable
// even when many posts share a createdAt millisecond.
const FEED_SORTS = {
  popular: ['totalReactions', 'createdAt', '_id'],
  // Latest is pure recency: pinned posts get no boost here.
  latest: ['createdAt', '_id'],
  default: ['isPinned', 'createdAt', '_id'],
};

function cursorKeyOf(post, feed) {
  const createdAt = new Date(post.createdAt).toISOString();
  if (feed === 'popular') return [post.totalReactions || 0, createdAt, String(post._id)];
  if (feed === 'latest') return [createdAt, String(post._id)];
  return [Boolean(post.isPinned), createdAt, String(post._id)];
}

function decodeFeedCursor(cursor, feed) {
  if (feed === 'latest') {
    const [createdAt, id] = decodeCursor(cursor, 2);
    const date = new Date(createdAt);
    if (Number.isNaN(date.getTime()) || !mongoose.isValidObjectId(id)) {
      throw ApiError.badRequest('Invalid pagination cursor', null, 'INVALID_CURSOR');
    }
    return [date, new mongoose.Types.ObjectId(id)];
  }
  const [first, createdAt, id] = decodeCursor(cursor, 3);
  const date = new Date(createdAt);
  const firstOk = feed === 'popular'
    ? typeof first === 'number' && Number.isFinite(first)
    : typeof first === 'boolean';
  if (!firstOk || Number.isNaN(date.getTime()) || !mongoose.isValidObjectId(id)) {
    throw ApiError.badRequest('Invalid pagination cursor', null, 'INVALID_CURSOR');
  }
  return [first, date, new mongoose.Types.ObjectId(id)];
}

/**
 * Online users allowed to hear about a post in the feed, respecting the
 * same rules as the feed query / assertCanViewPost:
 * - public / members: every connected (authenticated) member
 * - followers: only the author's followers
 * - always: the author and moderators
 * - never: users in a block relationship with the author (either
 *   direction), banned/suspended recipients, and — for a banned/suspended
 *   author — anyone but the author/moderators.
 * Only online users are considered, so no query runs when nobody is
 * connected. `onlineUsers` is injectable for tests.
 */
export async function feedAudienceIds({ authorId, visibility = 'public', groupId = null }, onlineUsers = getOnlineUsers()) {
  const author = String(authorId);
  const onlineIds = [...new Set((onlineUsers || []).map((u) => String(u.id || u)))];
  if (!onlineIds.length) return [];

  const [users, blocks, followerRows] = await Promise.all([
    // Include the author even if offline: their status gates the audience.
    User.find({ _id: { $in: [...new Set([...onlineIds, author])] } })
      .select('status role')
      .lean(),
    UserBlock.find({
      $or: [
        { blockerId: author, blockedId: { $in: onlineIds } },
        { blockedId: author, blockerId: { $in: onlineIds } },
      ],
    })
      .select('blockerId blockedId')
      .lean(),
    visibility === 'followers'
      ? Follow.find({ followingId: author, followerId: { $in: onlineIds } })
          .select('followerId')
          .lean()
      : Promise.resolve([]),
  ]);

  // Private-group posts: only active group members (plus author and
  // site moderators) may hear about them over sockets.
  const groupMembers = await privateGroupMemberIdsAmong(groupId, onlineIds);

  const byId = new Map(users.map((u) => [String(u._id), u]));
  const authorRow = byId.get(author);
  const authorHidden =
    authorRow?.status === MEMBER_STATUS.BANNED ||
    authorRow?.status === MEMBER_STATUS.SUSPENDED;
  const blockedIds = new Set(
    blocks.map((b) => String(String(b.blockerId) === author ? b.blockedId : b.blockerId))
  );
  const followerIds = new Set(followerRows.map((f) => String(f.followerId)));

  return onlineIds.filter((id) => {
    if (id === author) return true;
    const row = byId.get(id);
    if (!row) return false;
    if (row.status === MEMBER_STATUS.BANNED || row.status === MEMBER_STATUS.SUSPENDED) {
      return false;
    }
    if (MODERATOR_ROLES.has(row.role)) return true;
    if (groupMembers && !groupMembers.has(id)) return false;
    if (authorHidden || blockedIds.has(id)) return false;
    if (visibility === 'followers' && !followerIds.has(id)) return false;
    return true;
  });
}

/**
 * Emit a feed event to the post's audience only — never broadcast.
 * Minimal payload (ids + visibility); clients refetch through the
 * visibility-checked API. A failed audience lookup skips the emit
 * rather than falling back to broadcasting, and never fails the
 * create/delete that triggered it.
 */
export async function emitToFeedAudience(post, event, payload) {
  try {
    const audience = await feedAudienceIds({
      authorId: post.authorId,
      visibility: post.visibility,
      groupId: post.groupId || null,
    });
    emitToUsers(audience, event, payload);
  } catch (err) {
    logger.warn(`Feed emit ${event} skipped:`, err.message);
  }
}

const AUTH_FEEDS = new Set(['mine', 'following', 'saved', 'drafts']);

/** category param: single value or comma-separated list -> Mongo condition. */
function categoryCondition(category) {
  const values = String(category || '').split(',').map((c) => c.trim()).filter(Boolean);
  if (!values.length) return null;
  return values.length === 1 ? { category: values[0] } : { category: { $in: values } };
}

export const postService = {
  /**
   * Upload post photos to Cloudinary and record them as unattached
   * PostMedia owned by the uploader (postId: null). createPost only
   * accepts media the author owns; unattached media older than 24h is
   * removed by the orphan-media job.
   */
  async uploadPostMedia(files, ownerId) {
    if (!ownerId) throw ApiError.unauthorized('Authentication required', 'AUTH_REQUIRED');
    if (!cloudinaryProvider.isConfigured()) {
      throw ApiError.serviceUnavailable(
        'Cloudinary is not configured on the server. Post photos are unavailable; text posts still work.',
        'CLOUDINARY_NOT_CONFIGURED'
      );
    }
    if (!files?.length) throw ApiError.badRequest('No images uploaded', null, 'NO_IMAGES');
    await assertImageCountAllowed(files.length);

    const uploaded = [];
    try {
      for (const file of files) {
        uploaded.push(await cloudinaryProvider.uploadFile({ buffer: file.buffer }));
      }
    } catch (error) {
      await Promise.allSettled(uploaded.map((u) => cloudinaryProvider.deleteFile(u)));
      throw error;
    }

    let docs;
    try {
      docs = await PostMedia.insertMany(
        uploaded.map((u) => ({
          postId: null,
          ownerId,
          provider: 'cloudinary',
          providerFileId: u.publicId,
          url: u.url,
          mimeType: u.mimeType || 'image/jpeg',
          sizeBytes: u.sizeBytes || 1,
          width: u.width,
          height: u.height,
          alt: '',
          isPublic: true,
        }))
      );
    } catch (error) {
      await Promise.allSettled(uploaded.map((u) => cloudinaryProvider.deleteFile(u)));
      throw error;
    }

    return uploaded.map((u, i) => ({ ...u, id: docs[i]._id, mediaId: docs[i]._id }));
  },

  /**
   * Feed listing with visibility/block/banned enforcement and keyset
   * (cursor) pagination. `page` still works when no cursor is sent
   * (offset mode); the response always carries nextCursor + hasMore so
   * clients can switch to cursor mode at any point.
   */
  async listFeed({
    viewer = null, viewerId = null, category = '', postType = '',
    feed = 'all', authorId = '', cursor = null, page = 1, limit = 12,
  }) {
    const v = normalizeViewer(viewer || viewerId);
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 12));
    const safePage = Math.max(1, Number(page) || 1);
    if (AUTH_FEEDS.has(feed) && !v) {
      throw ApiError.unauthorized('Authentication required', 'AUTH_REQUIRED');
    }

    if (feed === 'saved') {
      return this.listSavedFeed({ v, category, postType, cursor, page: safePage, limit: safeLimit });
    }

    const conditions = [{ deletedAt: null, status: feed === 'drafts' ? 'draft' : 'published' }];
    const isOwnAuthorFilter = Boolean(authorId && v && String(authorId) === v.id);

    if (feed === 'mine' || feed === 'drafts') {
      conditions.push({ authorId: v.id });
    } else {
      const followingIds = v ? await getFollowingIds(v.id) : [];
      if (feed === 'following') {
        // Bounded: getFollowingIds caps the id list (MAX_FOLLOWING_IDS).
        conditions.push({ authorId: { $in: followingIds } });
      } else if (authorId) {
        conditions.push({ authorId });
      }
      // Private-group posts only surface for active members (public
      // groups for everyone); applies to profile (authorId) feeds too.
      // Query-level via denormalized Post.groupPrivacy — no fetching
      // every public group id (feedAccess.groupVisibilityConditionForViewer).
      conditions.push(await groupVisibilityConditionForViewer(v));
      if (!isOwnAuthorFilter) {
        conditions.push(visibilityCondition(v, followingIds));
        conditions.push(...(await hiddenAuthorConditions(v)));
      }
    }
    const categoryCond = categoryCondition(category);
    if (categoryCond) conditions.push(categoryCond);
    if (postType) conditions.push({ postType });

    const sortFields = FEED_SORTS[feed] || FEED_SORTS.default;
    const sortSpec = Object.fromEntries(sortFields.map((f) => [f, -1]));
    const baseFilter = { $and: conditions };

    let filter = baseFilter;
    if (cursor) {
      filter = { $and: [...conditions, keysetCondition(sortFields, decodeFeedCursor(cursor, feed))] };
    }

    let query = Post.find(filter)
      .populate('authorId', 'fullName username avatarUrl role')
      .populate('mediaIds', 'url providerFileId alt width height')
      .sort(sortSpec);
    // Fetch one extra row in cursor mode to know hasMore without a count.
    query = cursor
      ? query.limit(safeLimit + 1)
      : query.skip((safePage - 1) * safeLimit).limit(safeLimit);

    // Cursor mode knows hasMore from the extra row; skip the count query
    // entirely and report total: null. Offset mode still counts.
    const [fetched, total] = await Promise.all([
      query.lean(),
      cursor ? Promise.resolve(null) : Post.countDocuments(baseFilter),
    ]);
    const items = cursor ? fetched.slice(0, safeLimit) : fetched;
    const hasMore = cursor
      ? fetched.length > safeLimit
      : (safePage - 1) * safeLimit + items.length < total;
    const nextCursor = hasMore && items.length
      ? encodeCursor(cursorKeyOf(items[items.length - 1], feed))
      : null;

    return {
      items: await withViewerState(items, v),
      page: safePage, limit: safeLimit, total, hasMore, nextCursor,
    };
  },

  /** Saved feed: paginate Bookmark rows (newest saved first), then load
   *  the posts with the same visibility/block/banned rules as the feed.
   *  A page may contain fewer than `limit` items when saved posts have
   *  become invisible/deleted; nextCursor still advances past them. */
  async listSavedFeed({ v, category, postType, cursor, page, limit }) {
    let bookmarkQuery;
    if (cursor) {
      const [createdAt, id] = decodeCursor(cursor, 2);
      const date = new Date(createdAt);
      if (Number.isNaN(date.getTime()) || !mongoose.isValidObjectId(id)) {
        throw ApiError.badRequest('Invalid pagination cursor', null, 'INVALID_CURSOR');
      }
      bookmarkQuery = Bookmark.find({
        userId: v.id,
        ...keysetCondition(['createdAt', '_id'], [date, new mongoose.Types.ObjectId(id)]),
      }).sort({ createdAt: -1, _id: -1 }).limit(limit + 1);
    } else {
      bookmarkQuery = Bookmark.find({ userId: v.id })
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit);
    }

    const [fetched, total] = await Promise.all([
      bookmarkQuery.select('postId createdAt').lean(),
      cursor ? Promise.resolve(null) : Bookmark.countDocuments({ userId: v.id }),
    ]);
    const bookmarks = cursor ? fetched.slice(0, limit) : fetched;
    const hasMore = cursor ? fetched.length > limit : (page - 1) * limit + bookmarks.length < total;
    const nextCursor = hasMore && bookmarks.length
      ? encodeCursor([
          new Date(bookmarks[bookmarks.length - 1].createdAt).toISOString(),
          String(bookmarks[bookmarks.length - 1]._id),
        ])
      : null;

    const followingIds = await getFollowingIds(v.id);
    const conditions = [
      { deletedAt: null, status: 'published' },
      visibilityCondition(v, followingIds),
      await groupVisibilityConditionForViewer(v),
      ...(await hiddenAuthorConditions(v)),
    ];
    const savedCategoryCond = categoryCondition(category);
    if (savedCategoryCond) conditions.push(savedCategoryCond);
    if (postType) conditions.push({ postType });

    const postIds = bookmarks.map((b) => b.postId);
    const posts = postIds.length
      ? await Post.find({ _id: { $in: postIds }, $and: conditions })
          .populate('authorId', 'fullName username avatarUrl role')
          .populate('mediaIds', 'url providerFileId alt width height')
          .lean()
      : [];
    const byId = new Map(posts.map((p) => [String(p._id), p]));
    const items = postIds.map((id) => byId.get(String(id))).filter(Boolean);

    return {
      items: await withViewerState(items, v),
      page, limit, total, hasMore, nextCursor,
    };
  },

  async createPost(authorId, data, viewer = null) {
    const v = normalizeViewer(viewer) || { id: String(authorId), role: null };
    await assertPostingAllowed(v, data.status);

    // Media ownership: every referenced image must be an unattached
    // PostMedia owned by the author (uploaded via POST /posts/media).
    // Both the new mediaIds form and the legacy media[] form (matched by
    // Cloudinary publicId) are validated the same way.
    const mediaIds = [...new Set((data.mediaIds || []).map(String))];
    const legacyMedia = data.media || [];
    const legacyPublicIds = [...new Set(legacyMedia.map((m) => m.publicId))];
    await assertImageCountAllowed(mediaIds.length + legacyPublicIds.length);

    const ownDraftIds = mediaIds.length || legacyPublicIds.length ? (await Post.find({ authorId, status: 'draft', deletedAt: null }).select('_id').lean()).map((d) => d._id) : [];
    const ownedFilter = { ownerId: authorId, $or: [{ postId: null }, { postId: { $in: ownDraftIds } }] };
    const [docsById, docsByPublicId] = await Promise.all([
      mediaIds.length
        ? PostMedia.find({ ...ownedFilter, _id: { $in: mediaIds } }).lean()
        : Promise.resolve([]),
      legacyPublicIds.length
        ? PostMedia.find({ ...ownedFilter, providerFileId: { $in: legacyPublicIds } }).lean()
        : Promise.resolve([]),
    ]);
    if (docsById.length !== mediaIds.length || docsByPublicId.length !== legacyPublicIds.length) {
      throw ApiError.forbidden(
        'One or more images do not belong to you or are already attached to a post. Upload images first via POST /posts/media.',
        'MEDIA_NOT_OWNED'
      );
    }
    const idOrder = new Map(mediaIds.map((id, i) => [id, i]));
    const publicOrder = new Map(legacyPublicIds.map((id, i) => [id, i]));
    const mediaDocs = [
      ...docsById.sort((a, b) => idOrder.get(String(a._id)) - idOrder.get(String(b._id))),
      ...docsByPublicId.sort(
        (a, b) => publicOrder.get(a.providerFileId) - publicOrder.get(b.providerFileId)
      ),
    ].filter((doc, i, arr) => arr.findIndex((d) => String(d._id) === String(doc._id)) === i);

    const post = await Post.create({
      authorId,
      content: data.content,
      postType: data.postType,
      category: data.category,
      visibility: data.visibility,
      status: data.status,
      // Community-group post (set only by the group API, which has
      // already checked membership/approval); main-feed posts: null.
      groupId: data.groupId || null,
      // Denormalized group privacy for query-level feed filtering;
      // set only by the group API alongside groupId.
      groupPrivacy: data.groupId ? data.groupPrivacy || null : null,
      mediaIds: mediaDocs.map((d) => d._id),
      ...(data.bookMeta ? { bookMeta: data.bookMeta } : {}),
    });

    if (mediaDocs.length) {
      const altByPublicId = new Map(legacyMedia.map((m) => [m.publicId, m.alt || '']));
      const attached = await PostMedia.updateMany(
        { _id: { $in: mediaDocs.map((d) => d._id) }, ownerId: authorId, $or: [{ postId: null }, { postId: { $in: ownDraftIds } }] },
        { $set: { postId: post._id } }
      );
      if (attached.modifiedCount !== mediaDocs.length) {
        // Lost a race with another create using the same media: roll back.
        await Post.deleteOne({ _id: post._id });
        await PostMedia.updateMany(
          { _id: { $in: mediaDocs.map((d) => d._id) }, postId: post._id },
          { $set: { postId: null } }
        );
        throw ApiError.conflict('Images were already attached to another post', 'MEDIA_ALREADY_ATTACHED');
      }
      await Promise.all(
        mediaDocs
          .filter((d) => altByPublicId.get(d.providerFileId))
          .map((d) => PostMedia.updateOne({ _id: d._id }, { $set: { alt: altByPublicId.get(d.providerFileId) } }))
      );
    }

    if (data.status === 'published') {
      await User.updateOne({ _id: authorId }, { $inc: { 'stats.postsCount': 1 } });
      await emitToFeedAudience(post, 'feed:new-post', {
        postId: String(post._id),
        authorId: String(authorId),
        visibility: data.visibility,
        groupId: post.groupId ? String(post.groupId) : null,
      });
    }

    return { ...post.toObject(), media: mediaDocs.map(mediaShape) };
  },

  async getPostById(postId, viewer = null) {
    if (!mongoose.isValidObjectId(postId)) {
      throw ApiError.badRequest('Invalid identifier format', null, 'INVALID_OBJECT_ID');
    }
    const post = await Post.findOne({ _id: postId, deletedAt: null })
      .populate('authorId', 'fullName username avatarUrl role')
      .populate('mediaIds', 'url providerFileId alt width height')
      .lean();

    if (!post) throw ApiError.notFound('Post not found', 'POST_NOT_FOUND');
    await assertCanViewPost(post, viewer);

    const v = normalizeViewer(viewer);
    return (await withViewerState(post, v))[0];
  },

  async updatePost(postId, user, updates) {
    const post = await Post.findOne({ _id: postId, deletedAt: null });
    if (!post) throw ApiError.notFound('Post not found');

    if (String(post.authorId) !== String(user.id) && !MODERATOR_ROLES.has(user.role)) {
      throw ApiError.forbidden('Only the author or a moderator can edit this post');
    }

    const prevStatus = post.status;
    if (updates.status && updates.status !== prevStatus) {
      await assertPostingAllowed(user, updates.status);
    }
    if (post.groupId) {
      // A banned/removed/pending author can no longer edit their old
      // group post (site moderators exempt so they can still moderate).
      if (!MODERATOR_ROLES.has(user.role)) {
        await assertActiveGroupMember(post.groupId, user.id);
      }
      // Group posts keep the group's privacy as their gate: visibility
      // is not author-editable, and a pending/draft group post cannot
      // be self-published around post approval — only a group
      // owner/admin/moderator (or site moderator) may publish it,
      // normally via the group approve endpoint.
      if (updates.visibility !== undefined && updates.visibility !== post.visibility) {
        throw ApiError.forbidden(
          'Group post visibility follows the group privacy and cannot be changed',
          'GROUP_POST_VISIBILITY_LOCKED'
        );
      }
      if (updates.status === 'published' && prevStatus !== 'published'
          && !MODERATOR_ROLES.has(user.role)) {
        const membership = await getGroupMembership(post.groupId, user.id);
        if (!isActiveGroupAdmin(membership)) {
          throw ApiError.forbidden(
            'This group post needs admin approval before it can be published',
            'GROUP_POST_APPROVAL_REQUIRED'
          );
        }
      }
    }

    // Media sync runs only when mediaIds and/or the legacy media[] form is
    // present; absent means untouched, an explicit [] removes all images.
    // Desired images must either already be attached to THIS post (keep /
    // reorder, whoever uploaded them) or be unattached PostMedia owned by
    // the editor (fresh POST /posts/media uploads). Anything attached to
    // another post, or owned by someone else, is rejected before any write.
    const mediaRequested = updates.mediaIds !== undefined || updates.media !== undefined;
    let desiredMedia = null;
    let newlyAttachedIds = [];
    let removedMedia = [];
    if (mediaRequested) {
      const mediaIds = [...new Set((updates.mediaIds || []).map(String))];
      if (mediaIds.some((id) => !mongoose.isValidObjectId(id))) {
        throw ApiError.badRequest('Invalid identifier format', null, 'INVALID_OBJECT_ID');
      }
      const legacyMedia = updates.media || [];
      const legacyPublicIds = [...new Set(legacyMedia.map((m) => m.publicId))];

      const eligible = {
        $or: [{ postId: post._id }, { ownerId: user.id, postId: null }],
      };
      const [currentMedia, docsById, docsByPublicId] = await Promise.all([
        PostMedia.find({ postId: post._id }).lean(),
        mediaIds.length
          ? PostMedia.find({ _id: { $in: mediaIds }, ...eligible }).lean()
          : Promise.resolve([]),
        legacyPublicIds.length
          ? PostMedia.find({ providerFileId: { $in: legacyPublicIds }, ...eligible }).lean()
          : Promise.resolve([]),
      ]);
      if (docsById.length !== mediaIds.length || docsByPublicId.length !== legacyPublicIds.length) {
        throw ApiError.forbidden(
          'One or more images do not belong to you or are already attached to another post. Upload images first via POST /posts/media.',
          'MEDIA_NOT_OWNED'
        );
      }
      const idOrder = new Map(mediaIds.map((id, i) => [id, i]));
      const publicOrder = new Map(legacyPublicIds.map((id, i) => [id, i]));
      desiredMedia = [
        ...docsById.sort((a, b) => idOrder.get(String(a._id)) - idOrder.get(String(b._id))),
        ...docsByPublicId.sort(
          (a, b) => publicOrder.get(a.providerFileId) - publicOrder.get(b.providerFileId)
        ),
      ].filter((doc, i, arr) => arr.findIndex((d) => String(d._id) === String(doc._id)) === i);
      await assertImageCountAllowed(desiredMedia.length);

      const desiredIds = new Set(desiredMedia.map((d) => String(d._id)));
      removedMedia = currentMedia.filter((d) => !desiredIds.has(String(d._id)));
      newlyAttachedIds = desiredMedia
        .filter((d) => !d.postId)
        .map((d) => d._id);

      if (newlyAttachedIds.length) {
        // Conditional attach: only rows still unattached and editor-owned.
        const attached = await PostMedia.updateMany(
          { _id: { $in: newlyAttachedIds }, ownerId: user.id, postId: null },
          { $set: { postId: post._id } }
        );
        if (attached.modifiedCount !== newlyAttachedIds.length) {
          await PostMedia.updateMany(
            { _id: { $in: newlyAttachedIds }, postId: post._id },
            { $set: { postId: null } }
          );
          throw ApiError.conflict('Images were already attached to another post', 'MEDIA_ALREADY_ATTACHED');
        }
      }
      // Alt text from the legacy form applies to kept images too.
      const altByPublicId = new Map(legacyMedia.map((m) => [m.publicId, m.alt || '']));
      await Promise.all(
        desiredMedia
          .filter((d) => altByPublicId.get(d.providerFileId))
          .map((d) => PostMedia.updateOne({ _id: d._id }, { $set: { alt: altByPublicId.get(d.providerFileId) } }))
      );
    }

    const allowed = ['content', 'postType', 'category', 'visibility', 'status'];
    for (const key of allowed) {
      if (updates[key] !== undefined) post[key] = updates[key];
    }
    if (desiredMedia) post.mediaIds = desiredMedia.map((d) => d._id);
    if (updates.bookMeta !== undefined) {
      // null clears it; an object merges over the stored values so a
      // partial edit (e.g. rating only) keeps title/bookAuthor.
      if (updates.bookMeta === null) {
        post.bookMeta = undefined;
      } else {
        const existing = post.bookMeta?.toObject
          ? post.bookMeta.toObject()
          : { ...(post.bookMeta || {}) };
        post.bookMeta = { ...existing, ...updates.bookMeta };
      }
    }

    try {
      await post.save();
    } catch (err) {
      // Roll the fresh attachments back to unattached; removed media has
      // not been deleted yet, so the post keeps its previous images.
      if (newlyAttachedIds.length) {
        await PostMedia.updateMany(
          { _id: { $in: newlyAttachedIds }, postId: post._id },
          { $set: { postId: null } }
        ).catch(() => {});
      }
      throw err;
    }

    if (removedMedia.length) {
      // Delete removed images only after the post saved without them.
      // Cloudinary objects are destroyed only when no surviving PostMedia
      // row references the same providerFileId; failures are logged and
      // never fail the already-saved edit. Rows are deleted scoped to
      // this post so a concurrently re-attached image is never removed.
      const removedIds = removedMedia.map((d) => d._id);
      await Promise.allSettled(
        removedMedia
          .filter((d) => d.provider === 'cloudinary' && d.providerFileId)
          .map(async (d) => {
            const shared = await PostMedia.countDocuments({
              providerFileId: d.providerFileId,
              _id: { $nin: removedIds },
            });
            if (!shared) {
              await cloudinaryProvider.deleteFile({ publicId: d.providerFileId });
            }
          })
      ).then((results) => {
        for (const r of results) {
          if (r.status === 'rejected') {
            logger.warn('Removed post media cleanup failed:', r.reason?.message);
          }
        }
      });
      await PostMedia.deleteMany({ _id: { $in: removedIds }, postId: post._id });
    }

    // Keep author postsCount in sync across draft <-> published moves.
    // reactionsReceived likewise only counts reactions on published
    // posts, so it moves by the post's countable reaction total.
    if (prevStatus !== post.status) {
      const delta = post.status === 'published' ? 1 : -1;
      await User.updateOne({ _id: post.authorId }, { $inc: { 'stats.postsCount': delta } });
      const countable = await countablePostReactions(post);
      await adjustReactionsReceived(post.authorId, delta * countable);
    }

    // A draft going live is a new post for the feed audience, exactly
    // like createPost: followers/members get the "New posts available"
    // pill. Other transitions (published -> draft, edits) stay silent.
    if (prevStatus === 'draft' && post.status === 'published') {
      await emitToFeedAudience(post, 'feed:new-post', {
        postId: String(post._id),
        authorId: String(post.authorId?._id || post.authorId),
        visibility: post.visibility,
      });
    }

    // Same shape as getPostById/feed items: populated author + media
    // (withMedia) and the editor's myReaction/isBookmarked.
    if (typeof post.populate === 'function') {
      await post.populate([
        { path: 'authorId', select: 'fullName username avatarUrl role' },
        { path: 'mediaIds', select: 'url providerFileId alt width height' },
      ]);
    }
    const obj = typeof post.toObject === 'function' ? post.toObject() : { ...post };
    // Explicit null (not an omitted field) when there is no bookMeta, so
    // clients can tell "cleared by this edit" from "not reported".
    if (!obj.bookMeta?.title) obj.bookMeta = null;
    return (await withViewerState(obj, user))[0];
  },

  async deletePost(postId, user) {
    const post = await Post.findOne({ _id: postId, deletedAt: null });
    if (!post) throw ApiError.notFound('Post not found');

    // Authors may always delete their OWN post — including a group
    // post after leaving / being removed / being banned (edit, react
    // and comment stay blocked for non-active members). Someone
    // else's group post: site moderators keep their override; group
    // owner/admin/moderator only when ranked strictly above the
    // author (owner > admin > moderator > member), so a moderator
    // cannot delete the owner's post and an admin cannot either.
    let moderation = null;
    if (post.groupId) {
      const permission = await resolveGroupDeletePermission({
        groupId: post.groupId,
        actor: user,
        authorId: post.authorId,
      });
      if (!permission.allowed) {
        if (isActiveGroupAdmin(permission.actorMembership)) {
          throw ApiError.forbidden(
            'You cannot delete a post by a group member with an equal or higher role',
            'GROUP_ROLE_HIERARCHY'
          );
        }
        throw ApiError.forbidden('Only the author or a moderator can delete this post');
      }
      if (permission.via !== 'author') moderation = permission;
    } else if (
      String(post.authorId) !== String(user.id) &&
      !MODERATOR_ROLES.has(user.role)
    ) {
      throw ApiError.forbidden('Only the author or a moderator can delete this post');
    }

    const countableReactions =
      post.status === 'published' ? await countablePostReactions(post) : 0;
    post.deletedAt = new Date();
    await post.save();
    const mediaDocs = await PostMedia.find({ postId: post._id, provider: 'cloudinary' }).lean();
    await Promise.allSettled(
      mediaDocs.map((m) => cloudinaryProvider.deleteFile({ publicId: m.providerFileId }))
    );
    await PostMedia.deleteMany({ postId: post._id });
    if (post.status === 'published') {
      await User.updateOne({ _id: post.authorId }, { $inc: { 'stats.postsCount': -1 } });
      await adjustReactionsReceived(post.authorId, -countableReactions);
    }
    const payload = { postId: String(post._id), authorId: String(post.authorId) };
    emitToPost(post._id, 'post:deleted', payload);
    if (post.status === 'published') {
      await emitToFeedAudience(post, 'post:deleted', payload);
    }
    if (moderation) {
      await recordGroupModerationDelete({
        actor: user,
        via: moderation.via,
        actorGroupRole: moderation.actorMembership?.role || null,
        targetType: 'post',
        targetId: post._id,
        targetAuthorId: post.authorId,
        targetAuthorGroupRole: moderation.authorMembership?.role || null,
        groupId: post.groupId,
        groupSlug: moderation.group?.slug || null,
      });
    }
    return { deleted: true };
  },

  async togglePin(postId, user) {
    if (!MODERATOR_ROLES.has(user.role)) {
      throw ApiError.forbidden('Moderator permissions required to pin posts');
    }
    const post = await Post.findOne({ _id: postId, deletedAt: null });
    if (!post) throw ApiError.notFound('Post not found');
    post.isPinned = !post.isPinned;
    await post.save();
    return { isPinned: post.isPinned };
  },

  /**
   * Atomic reaction toggle/change/remove. Each branch is a single atomic
   * write and counters are $inc-ed only when that write actually changed
   * state, so concurrent toggles cannot double-count or leak E11000.
   * Enforces 1 active reaction per (postId, userId) via unique index.
   */
  async toggleReaction(postId, viewer, type) {
    const v = normalizeViewer(viewer);
    const post = await loadInteractablePost(postId, v, {
      select: 'authorId status visibility reactionCounts totalReactions',
    });
    const userId = v.id;

    let reaction = null;
    let isNewReaction = false;

    const removed = await Reaction.findOneAndDelete({ postId, userId, type });
    if (removed) {
      await Post.updateOne(
        { _id: postId },
        { $inc: { [`reactionCounts.${type}`]: -1, totalReactions: -1 } }
      );
      await adjustReactionsReceived(post.authorId, -1, userId);
      reaction = null;
    } else {
      const previous = await Reaction.findOneAndUpdate(
        { postId, userId, type: { $ne: type } },
        { $set: { type } },
        { new: false }
      ).lean();
      if (previous) {
        await Post.updateOne(
          { _id: postId },
          { $inc: { [`reactionCounts.${previous.type}`]: -1, [`reactionCounts.${type}`]: 1 } }
        );
        reaction = type;
      } else {
        try {
          const upserted = await Reaction.updateOne(
            { postId, userId },
            { $setOnInsert: { postId, userId, type } },
            { upsert: true }
          );
          if (upserted.upsertedCount > 0) {
            await Post.updateOne(
              { _id: postId },
              { $inc: { [`reactionCounts.${type}`]: 1, totalReactions: 1 } }
            );
            reaction = type;
            isNewReaction = true;
          } else {
            // Concurrent insert won the race; report the stored reaction
            // without touching counters (the winner already counted it).
            const current = await Reaction.findOne({ postId, userId }).select('type').lean();
            reaction = current?.type || null;
          }
        } catch (err) {
          if (err?.code !== 11000) throw err;
          const current = await Reaction.findOne({ postId, userId }).select('type').lean();
          reaction = current?.type || null;
        }
      }
    }

    const fresh = await Post.findById(postId).select('reactionCounts totalReactions').lean();
    const result = {
      reaction,
      reactionCounts: fresh?.reactionCounts || post.reactionCounts,
      totalReactions: fresh?.totalReactions ?? post.totalReactions,
    };

    emitToPost(postId, 'post:reaction', { postId: String(postId), actorId: userId, ...result });
    if (isNewReaction) {
      await adjustReactionsReceived(post.authorId, 1, userId);
      // A banned/departed author of a private-group post must not be
      // notified about activity inside the group.
      const groupMembers = await privateGroupMemberIdsAmong(post.groupId, [post.authorId]);
      if (!groupMembers || groupMembers.has(String(post.authorId))) {
        await createNotification({
        recipientId: post.authorId,
        actorId: userId,
        type: 'reaction',
        title: 'আপনার পোস্টে প্রতিক্রিয়া / New reaction on your post',
        body: `${v.username ? `@${v.username}` : 'Someone'} reacted ${type} to your post`,
        link: `/posts/${postId}`,
        // Toggle off/on (or re-react) within a day must not re-notify.
          dedupeWindowMs: 24 * 60 * 60 * 1000,
        });
      }
    }
    return result;
  },

  /** Who reacted to a post, newest first, cursor paginated. Reactors in a
   *  block relationship with the viewer, and banned/suspended reactors,
   *  are hidden from regular viewers. */
  async listReactions(postId, viewer, { cursor = null, limit = 20, type = '' } = {}) {
    const v = normalizeViewer(viewer);
    const post = await loadViewablePost(postId, v, {
      select: 'authorId status visibility reactionCounts totalReactions',
    });
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));

    const conditions = [{ postId }];
    if (type) conditions.push({ type });
    const hidden = await hiddenAuthorConditions(v);
    // hiddenAuthorConditions targets authorId; reactions key the user as userId.
    for (const cond of hidden) {
      if (cond.authorId?.$nin) conditions.push({ userId: { $nin: cond.authorId.$nin } });
    }
    if (cursor) {
      const [createdAt, id] = decodeCursor(cursor, 2);
      const date = new Date(createdAt);
      if (Number.isNaN(date.getTime()) || !mongoose.isValidObjectId(id)) {
        throw ApiError.badRequest('Invalid pagination cursor', null, 'INVALID_CURSOR');
      }
      conditions.push(keysetCondition(['createdAt', '_id'], [date, new mongoose.Types.ObjectId(id)]));
    }

    const fetched = await Reaction.find({ $and: conditions })
      .populate('userId', 'fullName username avatarUrl')
      .sort({ createdAt: -1, _id: -1 })
      .limit(safeLimit + 1)
      .lean();
    const rows = fetched.slice(0, safeLimit);
    const hasMore = fetched.length > safeLimit;
    const items = rows.map((r) => ({
      id: r._id,
      type: r.type,
      createdAt: r.createdAt,
      user: r.userId && typeof r.userId === 'object'
        ? { id: r.userId._id, fullName: r.userId.fullName, username: r.userId.username, avatarUrl: r.userId.avatarUrl }
        : { id: r.userId },
    }));
    return {
      items,
      limit: safeLimit,
      hasMore,
      nextCursor: hasMore && rows.length
        ? encodeCursor([new Date(rows[rows.length - 1].createdAt).toISOString(), String(rows[rows.length - 1]._id)])
        : null,
      reactionCounts: post.reactionCounts,
      totalReactions: post.totalReactions,
    };
  },

  async sharePost(postId, viewer) {
    const v = normalizeViewer(viewer);
    await loadInteractablePost(postId, v, { select: 'authorId status visibility shareCount', groupInteraction: false });
    const updated = await Post.findOneAndUpdate(
      { _id: postId, deletedAt: null },
      { $inc: { shareCount: 1 } },
      { new: true }
    ).select('shareCount').lean();
    if (!updated) throw ApiError.notFound('Post not found', 'POST_NOT_FOUND');
    emitToPost(postId, 'post:share', {
      postId: String(postId), actorId: v.id, shareCount: updated.shareCount,
    });
    return { shareCount: updated.shareCount };
  },

  async toggleBookmark(postId, viewer) {
    const v = normalizeViewer(viewer);
    await loadInteractablePost(postId, v, { select: 'authorId status visibility', groupInteraction: false });
    const userId = v.id;

    const removed = await Bookmark.findOneAndDelete({ postId, userId });
    if (removed) return { bookmarked: false };

    try {
      await Bookmark.create({ postId, userId });
    } catch (err) {
      if (err?.code !== 11000) throw err; // concurrent bookmark: already saved
    }
    return { bookmarked: true };
  },
};
