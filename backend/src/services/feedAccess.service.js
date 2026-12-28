import mongoose from 'mongoose';
import { MEMBER_STATUS, ROLES } from '../constants/index.js';
import { CommunitySettings } from '../models/CommunitySettings.js';
import { Follow } from '../models/Follow.js';
import { Post } from '../models/Post.js';
import { User } from '../models/User.js';
import { UserBlock } from '../models/UserBlock.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * Shared feed access rules: post visibility (public / members / followers),
 * user blocks (both directions), banned/suspended authors, and community
 * posting settings. Used by post/comment/search services and by the socket
 * post-room join check. Imports models only, so sockets can import it
 * without a circular dependency.
 */

export const MODERATOR_ROLES = new Set([
  ROLES.SUPER_ADMIN,
  ROLES.ADMIN,
  ROLES.MODERATOR,
  ROLES.CONTENT_MODERATOR,
]);

// Bounds so a pathological account cannot make feed queries unbounded.
export const MAX_FOLLOWING_IDS = 1000;
export const MAX_BLOCKED_IDS = 1000;
export const MAX_BANNED_IDS = 5000;

/** Accept a viewer object ({ id, role, username }), a bare id, or null. */
export function normalizeViewer(viewer) {
  if (!viewer) return null;
  if (typeof viewer === 'string' || viewer instanceof mongoose.Types.ObjectId) {
    return { id: String(viewer), role: null, username: null };
  }
  if (!viewer.id) return null;
  return { id: String(viewer.id), role: viewer.role || null, username: viewer.username || null };
}

export function isModerator(viewer) {
  const v = normalizeViewer(viewer);
  return Boolean(v && MODERATOR_ROLES.has(v.role));
}

function authorIdOf(post) {
  const raw = post?.authorId;
  if (!raw) return null;
  return String(raw._id || raw);
}

/** Ids the viewer has blocked PLUS ids that have blocked the viewer. */
export async function getBlockedIds(viewerId) {
  if (!viewerId) return [];
  const rows = await UserBlock.find({
    $or: [{ blockerId: viewerId }, { blockedId: viewerId }],
  })
    .select('blockerId blockedId')
    .limit(MAX_BLOCKED_IDS)
    .lean();
  const ids = new Set();
  for (const row of rows) {
    const other =
      String(row.blockerId) === String(viewerId) ? row.blockedId : row.blockerId;
    ids.add(String(other));
  }
  return [...ids];
}

/** Author ids whose posts are hidden from regular viewers. */
export async function getBannedAuthorIds() {
  const rows = await User.find({
    status: { $in: [MEMBER_STATUS.BANNED, MEMBER_STATUS.SUSPENDED] },
  })
    .select('_id')
    .limit(MAX_BANNED_IDS)
    .lean();
  return rows.map((r) => String(r._id));
}

/**
 * Ids the viewer follows. Follow direction: followerId follows followingId,
 * so a 'followers'-visibility post by author A is visible to viewer V when
 * a Follow row { followerId: V, followingId: A } exists.
 */
export async function getFollowingIds(viewerId, limit = MAX_FOLLOWING_IDS) {
  if (!viewerId) return [];
  const rows = await Follow.find({ followerId: viewerId })
    .select('followingId')
    .limit(limit)
    .lean();
  return rows.map((r) => String(r.followingId));
}

/**
 * Mongo condition limiting a post query to what the viewer may see:
 * - anonymous: public only
 * - member: public + members, own posts (any visibility), and
 *   followers-visibility posts by authors the viewer follows
 */
export function visibilityCondition(viewer, followingIds = []) {
  const v = normalizeViewer(viewer);
  if (!v) return { visibility: 'public' };
  return {
    $or: [
      { visibility: { $in: ['public', 'members'] } },
      { visibility: 'followers', authorId: { $in: [v.id, ...followingIds] } },
      { authorId: v.id },
    ],
  };
}

/**
 * Conditions that hide blocked (both directions) and banned/suspended
 * authors from a feed query. The viewer's own posts are never hidden by
 * these (the viewer cannot be banned/suspended and still authenticated;
 * moderators bypass the banned-author filter so they can moderate).
 */
export async function hiddenAuthorConditions(viewer) {
  const v = normalizeViewer(viewer);
  const [blockedIds, bannedIds] = await Promise.all([
    v ? getBlockedIds(v.id) : Promise.resolve([]),
    v && isModerator(v) ? Promise.resolve([]) : getBannedAuthorIds(),
  ]);
  const hidden = [...new Set([...blockedIds, ...bannedIds])].filter(
    (id) => !v || id !== v.id
  );
  return hidden.length ? [{ authorId: { $nin: hidden } }] : [];
}

/**
 * Assert the viewer may see this post. Throws 404 (not 403) for posts the
 * viewer may not see, so existence of members/followers/blocked/banned
 * content is not leaked; drafts keep the historical 403 for non-authors.
 * Author and moderators always pass.
 */
export async function assertCanViewPost(post, viewer) {
  const v = normalizeViewer(viewer);
  const authorId = authorIdOf(post);
  if (v && authorId === v.id) return;
  if (isModerator(v)) return;

  if (post.status === 'draft') {
    throw ApiError.forbidden('You do not have access to this draft');
  }
  const notFound = () => ApiError.notFound('Post not found', 'POST_NOT_FOUND');

  if (post.visibility === 'members' && !v) throw notFound();
  if (post.visibility === 'followers') {
    if (!v) throw notFound();
    const follows = await Follow.exists({ followerId: v.id, followingId: authorId });
    if (!follows) throw notFound();
  }

  const [author, block] = await Promise.all([
    User.findById(authorId).select('status').lean(),
    v
      ? UserBlock.exists({
          $or: [
            { blockerId: v.id, blockedId: authorId },
            { blockerId: authorId, blockedId: v.id },
          ],
        })
      : Promise.resolve(null),
  ]);
  if (!author) throw notFound();
  if (
    author.status === MEMBER_STATUS.BANNED ||
    author.status === MEMBER_STATUS.SUSPENDED
  ) {
    throw notFound();
  }
  if (block) throw notFound();
}

/** Load a post (lean) and assert the viewer may see it. */
export async function loadViewablePost(postId, viewer, { select = null } = {}) {
  if (!mongoose.isValidObjectId(postId)) {
    throw ApiError.badRequest('Invalid identifier format', null, 'INVALID_OBJECT_ID');
  }
  let query = Post.findOne({ _id: postId, deletedAt: null });
  if (select) query = query.select(select);
  const post = await query.lean();
  if (!post) throw ApiError.notFound('Post not found', 'POST_NOT_FOUND');
  await assertCanViewPost(post, viewer);
  return post;
}

/** Viewable + published: required before reacting/commenting/sharing. */
export async function loadInteractablePost(postId, viewer, options) {
  const post = await loadViewablePost(postId, viewer, options);
  if (post.status !== 'published') {
    throw ApiError.forbidden('Cannot interact with a draft post', 'POST_NOT_PUBLISHED');
  }
  return post;
}

const SETTINGS_DEFAULTS = {
  postingEnabled: true,
  commentsEnabled: true,
  maxPostImages: 4,
};

export async function getCommunitySettings() {
  const settings = await CommunitySettings.findOne({ key: 'default' }).lean();
  return { ...SETTINGS_DEFAULTS, ...(settings || {}) };
}

/** Drafts stay allowed while posting is disabled; publishing is blocked. */
export async function assertPostingAllowed(viewer, status) {
  if (status !== 'published' || isModerator(viewer)) return;
  const settings = await getCommunitySettings();
  if (settings.postingEnabled === false) {
    throw ApiError.forbidden('Posting is currently disabled by the community admins', 'POSTING_DISABLED');
  }
}

export async function assertCommentsAllowed(viewer) {
  if (isModerator(viewer)) return;
  const settings = await getCommunitySettings();
  if (settings.commentsEnabled === false) {
    throw ApiError.forbidden('Comments are currently disabled by the community admins', 'COMMENTS_DISABLED');
  }
}

export async function assertImageCountAllowed(count) {
  const settings = await getCommunitySettings();
  const max = settings.maxPostImages ?? SETTINGS_DEFAULTS.maxPostImages;
  if (count > max) {
    throw ApiError.badRequest(
      `A post can have at most ${max} image(s)`,
      null,
      'TOO_MANY_IMAGES'
    );
  }
  return max;
}
