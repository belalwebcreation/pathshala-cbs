import mongoose from 'mongoose';
import { MEMBER_STATUS, ROLES } from '../constants/index.js';
import { AuditLog } from '../models/AuditLog.js';
import { CommunityGroup } from '../models/CommunityGroup.js';
import { CommunityGroupMember } from '../models/CommunityGroupMember.js';
import { CommunitySettings } from '../models/CommunitySettings.js';
import { Follow } from '../models/Follow.js';
import { ModerationAction } from '../models/ModerationAction.js';
import { Post } from '../models/Post.js';
import { User } from '../models/User.js';
import { UserBlock } from '../models/UserBlock.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';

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
export const MAX_GROUP_IDS = 1000;
export const MAX_PUBLIC_GROUP_IDS = 5000;
export const GROUP_ADMIN_ROLES = new Set(['owner', 'admin', 'moderator']);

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


/** Community-group ids where the viewer is an ACTIVE member. Pending /
 *  invited / banned memberships grant no access to private content. */
export async function getAccessibleGroupIds(viewerId) {
  if (!viewerId) return [];
  const rows = await CommunityGroupMember.find({ user: viewerId, status: 'active' })
    .select('group')
    .limit(MAX_GROUP_IDS)
    .lean();
  return rows.map((r) => String(r.group?._id || r.group));
}

/** Live public community-group ids (their posts are readable by anyone,
 *  including anonymous viewers, subject to the post visibility rules). */
export async function getPublicGroupIds() {
  const rows = await CommunityGroup.find({ privacy: 'public', deletedAt: null })
    .select('_id')
    .limit(MAX_PUBLIC_GROUP_IDS)
    .lean();
  return rows.map((r) => String(r._id));
}

/**
 * Query-level group visibility for list surfaces (feed, saved, search,
 * profile comments) WITHOUT fetching every public group id: public
 * group posts carry the denormalized Post.groupPrivacy='public'
 * (synced on post creation + group privacy change, backfilled at boot
 * for legacy rows — see backfillGroupPostPrivacy), private group
 * posts match only via the viewer's own ACTIVE memberships (bounded
 * by MAX_GROUP_IDS), and groups the viewer is banned from are always
 * excluded, public ones included. A group post whose groupPrivacy is
 * still missing (legacy, pre-backfill) matches only for active
 * members — the privacy-safe direction. Non-members therefore never
 * see private group posts in any list surface.
 */
export async function groupVisibilityConditionForViewer(viewer) {
  const v = normalizeViewer(viewer);
  const branches = [{ groupId: null }];
  if (!v) {
    branches.push({ groupPrivacy: 'public' });
    return { $or: branches };
  }
  const memberships = await CommunityGroupMember.find({
    user: v.id,
    status: { $in: ['active', 'banned'] },
  })
    .select('group status')
    .limit(MAX_GROUP_IDS)
    .lean();
  const activeIds = [];
  const bannedIds = [];
  for (const row of memberships) {
    const id = String(row.group?._id || row.group);
    if (row.status === 'banned') bannedIds.push(id);
    else activeIds.push(id);
  }
  branches.push(
    bannedIds.length
      ? { groupPrivacy: 'public', groupId: { $nin: bannedIds } }
      : { groupPrivacy: 'public' }
  );
  if (activeIds.length) branches.push({ groupId: { $in: activeIds } });
  return { $or: branches };
}

/**
 * One-time/idempotent sync of Post.groupPrivacy from each live group.
 * Runs at server boot (legacy rows created before the denormalized
 * field existed); afterwards create-post and group privacy changes
 * keep it current, so this normally matches zero rows.
 */
export async function backfillGroupPostPrivacy() {
  const groups = await CommunityGroup.find({ deletedAt: null })
    .select('_id privacy')
    .lean();
  let updated = 0;
  for (const group of groups) {
    const result = await Post.updateMany(
      { groupId: group._id, groupPrivacy: { $ne: group.privacy } },
      { $set: { groupPrivacy: group.privacy } }
    );
    updated += result?.modifiedCount || 0;
  }
  return updated;
}

/** Every group whose posts the viewer may see in list surfaces:
 *  public groups plus private groups they actively belong to.
 *  @deprecated List surfaces use groupVisibilityConditionForViewer
 *  (no unbounded public-group-id fetch); kept only for compatibility. */
export async function getVisibleGroupIds(viewer) {
  const v = normalizeViewer(viewer);
  if (!v) return getPublicGroupIds();
  const [publicIds, memberships] = await Promise.all([
    getPublicGroupIds(),
    CommunityGroupMember.find({ user: v.id, status: { $in: ['active', 'banned'] } })
      .select('group status')
      .limit(MAX_GROUP_IDS)
      .lean(),
  ]);
  const visible = new Set(publicIds);
  for (const row of memberships) {
    const id = String(row.group?._id || row.group);
    // Banned members lose access even to a public group's posts.
    if (row.status === 'banned') visible.delete(id);
    else visible.add(id);
  }
  return [...visible];
}

/**
 * Mongo condition limiting a post query to non-group posts plus posts
 * in groups the viewer may see. { groupId: null } also matches legacy
 * posts with no groupId field. Private-group posts of non-members
 * (pending/invited/banned included) never match.
 */
export function groupVisibilityCondition(visibleGroupIds = []) {
  const ids = (visibleGroupIds || []).map(String);
  return { $or: [{ groupId: null }, { groupId: { $in: ids } }] };
}

/** The viewer's membership row in one group (any status), or null. */
export async function getGroupMembership(groupId, viewerId) {
  if (!groupId || !viewerId) return null;
  return CommunityGroupMember.findOne({ group: groupId, user: viewerId })
    .select('role status')
    .lean();
}

export function isActiveGroupAdmin(membership) {
  return Boolean(
    membership && membership.status === 'active' && GROUP_ADMIN_ROLES.has(membership.role)
  );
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
  const isAuthor = Boolean(v && authorId === v.id);
  const notFoundEarly = () => ApiError.notFound('Post not found', 'POST_NOT_FOUND');

  // Community-group gate runs BEFORE the author shortcut: a banned or
  // departed author loses access to their private-group posts too, and
  // a pending (awaiting approval) post is visible only to its author
  // and the group's owner/admins/moderators. Site moderators bypass
  // both so they can moderate. Non-members always get 404, never 403,
  // so private-group content existence is not leaked.
  const groupId = post?.groupId ? String(post.groupId._id || post.groupId) : null;
  if (groupId && !isModerator(v)) {
    const [group, membership] = await Promise.all([
      CommunityGroup.findById(groupId).select('privacy deletedAt').lean(),
      v ? getGroupMembership(groupId, v.id) : Promise.resolve(null),
    ]);
    if (!group || group.deletedAt) throw notFoundEarly();
    const activeMember = membership?.status === 'active';
    if (membership?.status === 'banned') throw notFoundEarly();
    if (group.privacy === 'private' && !activeMember) throw notFoundEarly();
    if (post.status === 'pending' && !isAuthor && !isActiveGroupAdmin(membership)) {
      throw notFoundEarly();
    }
  }

  if (isAuthor) return;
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
  if (select) {
    // groupId must always be loaded or the private-group gate in
    // assertCanViewPost would silently not run for this caller.
    const fields = String(select).split(/\s+/).filter(Boolean);
    if (!fields.includes('groupId')) fields.push('groupId');
    query = query.select(fields.join(' '));
  }
  const post = await query.lean();
  if (!post) throw ApiError.notFound('Post not found', 'POST_NOT_FOUND');
  await assertCanViewPost(post, viewer);
  return post;
}

/**
 * Community-group moderation hierarchy: owner > admin > moderator >
 * member. A group moderator/admin may delete another member's group
 * post/comment only when ranked STRICTLY above the author, so a
 * moderator cannot delete the owner's (or an admin's, or another
 * moderator's) content and an admin cannot delete the owner's (or
 * another admin's); the owner can delete anyone's. Site moderators
 * (MODERATOR_ROLES) keep their existing override. Authors can always
 * delete their OWN group post/comment, even after leaving, being
 * removed, or being banned (edit/react/comment stay blocked).
 */
export const GROUP_ROLE_RANK = Object.freeze({
  owner: 4,
  admin: 3,
  moderator: 2,
  member: 1,
});

export function groupRoleRank(role) {
  return GROUP_ROLE_RANK[role] || 0;
}

/**
 * Rank of a content author inside the group. The group owner counts
 * as owner even if their membership row is missing/stale; an author
 * with no membership row (left/removed) ranks below member, so group
 * moderators can still clean up departed members' content.
 */
export function groupAuthorRank({ authorId, authorMembership, group }) {
  const ownerId = group?.owner ? String(group.owner._id || group.owner) : null;
  if (ownerId && authorId && ownerId === String(authorId)) {
    return GROUP_ROLE_RANK.owner;
  }
  return authorMembership ? groupRoleRank(authorMembership.role) : 0;
}

/** True when an ACTIVE group owner/admin/moderator outranks the author. */
export function canGroupModerateDelete({ actorMembership, authorId, authorMembership, group }) {
  if (!isActiveGroupAdmin(actorMembership)) return false;
  return (
    groupRoleRank(actorMembership.role) >
    groupAuthorRank({ authorId, authorMembership, group })
  );
}

/**
 * Viewer flags for a group post/comment payload, so clients can show
 * Join (non-member) instead of like/comment, and hide delete where
 * the hierarchy forbids it. viewerGroupRole is the ACTIVE role only
 * (null for pending/invited/banned/non-members); the raw status is
 * in viewerGroupStatus. canModerate means the viewer holds moderation
 * standing (site moderator or active group owner/admin/moderator),
 * even when canDelete is false for this specific (higher-ranked)
 * author's content.
 */
export function groupViewerFlags({ viewer, authorId, viewerMembership, authorMembership, group }) {
  const v = normalizeViewer(viewer);
  const isAuthor = Boolean(v && authorId && String(authorId) === v.id);
  const siteModerator = isModerator(v);
  const activeMember = viewerMembership?.status === 'active';
  return {
    viewerGroupRole: activeMember ? viewerMembership.role : null,
    viewerGroupStatus: viewerMembership?.status || null,
    viewerIsGroupMember: Boolean(activeMember),
    canModerate: Boolean(siteModerator || isActiveGroupAdmin(viewerMembership)),
    canDelete: Boolean(
      isAuthor ||
        siteModerator ||
        canGroupModerateDelete({
          actorMembership: viewerMembership,
          authorId,
          authorMembership,
          group,
        })
    ),
  };
}

/**
 * Resolve whether `actor` may delete group content by `authorId`.
 * Returns { allowed, via, isAuthor, isSiteModerator, actorMembership,
 * authorMembership, group } where via is 'author' | 'site_moderator'
 * | 'group_moderator' | null. Membership/group rows are only fetched
 * when the group hierarchy actually decides (not for the author or a
 * site moderator, who are allowed outright).
 */
export async function resolveGroupDeletePermission({ groupId, actor, authorId }) {
  const v = normalizeViewer(actor);
  const isAuthor = Boolean(v && authorId && String(authorId) === v.id);
  const siteModerator = isModerator(v);
  if (isAuthor) {
    return { allowed: true, via: 'author', isAuthor, isSiteModerator: siteModerator, actorMembership: null, authorMembership: null, group: null };
  }
  if (siteModerator) {
    return { allowed: true, via: 'site_moderator', isAuthor, isSiteModerator: siteModerator, actorMembership: null, authorMembership: null, group: null };
  }
  if (!groupId || !v) {
    return { allowed: false, via: null, isAuthor, isSiteModerator: siteModerator, actorMembership: null, authorMembership: null, group: null };
  }
  const [actorMembership, authorMembership, group] = await Promise.all([
    getGroupMembership(groupId, v.id),
    authorId ? getGroupMembership(groupId, authorId) : Promise.resolve(null),
    CommunityGroup.findById(groupId).select('slug name privacy owner deletedAt').lean(),
  ]);
  const allowed = canGroupModerateDelete({
    actorMembership,
    authorId,
    authorMembership,
    group,
  });
  return {
    allowed,
    via: allowed ? 'group_moderator' : null,
    isAuthor,
    isSiteModerator: siteModerator,
    actorMembership,
    authorMembership,
    group,
  };
}

/**
 * Audit-log a group moderation delete (someone else's group post or
 * comment removed by a group owner/admin/moderator or a site
 * moderator) in BOTH existing logs: AuditLog (admin audit list) and
 * ModerationAction (post_removed/comment_removed). Best-effort: the
 * delete has already happened, so a log failure is warned, never
 * turned into a 500 the actor would retry against a gone post.
 * Authors deleting their own content are not moderation and are not
 * logged here.
 */
export async function recordGroupModerationDelete({
  actor,
  via,
  actorGroupRole = null,
  targetType, // 'post' | 'comment'
  targetId,
  targetAuthorId,
  targetAuthorGroupRole = null,
  groupId,
  groupSlug = null,
}) {
  const v = normalizeViewer(actor);
  if (!v || !targetId) return;
  const metadata = {
    groupId: groupId ? String(groupId) : null,
    groupSlug: groupSlug || null,
    targetAuthorId: targetAuthorId ? String(targetAuthorId) : null,
    targetAuthorGroupRole: targetAuthorGroupRole || null,
    actorGroupRole: actorGroupRole || null,
    via: via || null,
  };
  const results = await Promise.allSettled([
    AuditLog.create({
      actorId: v.id,
      actorRole:
        via === 'group_moderator' && actorGroupRole
          ? `group:${actorGroupRole}`
          : v.role || '',
      action: `community_group_${targetType}_deleted`,
      targetType,
      targetId,
      metadata,
      ipAddress: '',
    }),
    ModerationAction.create({
      actorId: v.id,
      action: targetType === 'comment' ? 'comment_removed' : 'post_removed',
      targetType,
      targetId,
      reason: '',
      metadata,
    }),
  ]);
  for (const result of results) {
    if (result.status === 'rejected') {
      logger.warn('Group moderation audit log failed:', result.reason?.message);
    }
  }
}

/** Throw unless the viewer is an ACTIVE member of the group. Used
 *  before editing/reacting/commenting on group content, so a
 *  banned, pending, invited or removed author/member cannot keep
 *  acting on old group posts. (Deleting one's OWN group post/comment
 *  is the exception — see resolveGroupDeletePermission.) Site
 *  moderators are exempt at call sites. */
export async function assertActiveGroupMember(groupId, viewerId) {
  const membership = await getGroupMembership(groupId, viewerId);
  if (membership?.status === 'banned') {
    throw ApiError.forbidden('You are banned from this group', 'GROUP_BANNED');
  }
  if (membership?.status !== 'active') {
    throw ApiError.forbidden('You must be an active group member', 'GROUP_MEMBERSHIP_REQUIRED');
  }
  return membership;
}

/** Viewable + published: required before reacting/commenting/sharing.
 *  Group posts additionally require ACTIVE membership to interact
 *  (react/comment/reply/comment-react), even in public groups:
 *  anyone may read a public group, only members may interact — so
 *  banned/pending/invited/removed members cannot keep acting on old
 *  group posts. Site moderators exempt. Pass
 *  { groupInteraction: false } for passive actions (bookmark/share). */
export async function loadInteractablePost(postId, viewer, options = {}) {
  const { groupInteraction = true, ...rest } = options || {};
  const post = await loadViewablePost(postId, viewer, rest);
  if (post.status !== 'published') {
    throw ApiError.forbidden('Cannot interact with an unpublished post', 'POST_NOT_PUBLISHED');
  }
  const v = normalizeViewer(viewer);
  if (groupInteraction && post.groupId && v && !isModerator(v)) {
    const membership = await getGroupMembership(post.groupId, v.id);
    if (membership?.status !== 'active') {
      throw ApiError.forbidden(
        membership?.status === 'banned'
          ? 'You are banned from this group'
          : 'You must be an active group member to interact with this post',
        membership?.status === 'banned' ? 'GROUP_BANNED' : 'GROUP_MEMBERSHIP_REQUIRED'
      );
    }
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

/**
 * Socket feed audience gate for a group post: null when the post is not
 * in a private group (normal audience rules apply), otherwise the set
 * of given user ids who are ACTIVE members of the private group.
 * A deleted/missing group yields an empty set (nobody hears about it).
 */
export async function privateGroupMemberIdsAmong(groupId, userIds) {
  if (!groupId) return null;
  const group = await CommunityGroup.findById(groupId).select('privacy deletedAt').lean();
  if (!group || group.deletedAt) return new Set();
  if (group.privacy !== 'private') return null;
  const ids = [...new Set((userIds || []).map(String))];
  if (!ids.length) return new Set();
  const rows = await CommunityGroupMember.find({
    group: groupId,
    status: 'active',
    user: { $in: ids },
  })
    .select('user')
    .lean();
  return new Set(rows.map((r) => String(r.user?._id || r.user)));
}
