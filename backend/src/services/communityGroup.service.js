import mongoose from 'mongoose';
import { cloudinaryProvider } from '../integrations/storage/CloudinaryStorageProvider.js';
import { CommunityGroup } from '../models/CommunityGroup.js';
import { CommunityGroupMember } from '../models/CommunityGroupMember.js';
import { Post } from '../models/Post.js';
import { Report } from '../models/Report.js';
import { User } from '../models/User.js';
import { UserBlock } from '../models/UserBlock.js';
import { ApiError } from '../utils/ApiError.js';
import {
  assertCanViewPost,
  assertPostingAllowed,
  hiddenAuthorConditions,
  normalizeViewer,
} from './feedAccess.service.js';
import { createNotification } from './notification.service.js';
import { emitToFeedAudience, postService, withViewerState } from './post.service.js';
import { logger } from '../utils/logger.js';
import { adjustUserStat } from './userStats.service.js';

/**
 * Facebook-style community groups. Privacy is enforced here for
 * group-scoped surfaces and centrally in feedAccess.service.js for
 * every other surface a group post can leak through (feed, explore/
 * latest/popular, search, profile posts/comments, saved, post detail,
 * comments, reactions, bookmarks, socket post rooms + feed audience,
 * mention/author notifications).
 */

const ROLE_RANK = { owner: 4, admin: 3, moderator: 2, member: 1 };
const ADMIN_ROLES = new Set(['owner', 'admin']);
const MOD_ROLES = new Set(['owner', 'admin', 'moderator']);

export function slugifyGroupName(name) {
  const base = String(name || '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');
  return base.length >= 3 ? base : `group-${base || 'community'}`.slice(0, 80);
}

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const COMMUNITY_GROUP_COVER_PREFIX = 'pathshala-cbs/community-groups/';
const COMMUNITY_GROUP_COVER_PUBLIC_ID_PATTERN =
  /^pathshala-cbs\/community-groups\/[A-Za-z0-9_\/-]+$/;

/** True only for a Cloudinary id inside the community-groups folder. */
export function isCommunityGroupCoverPublicId(publicId) {
  return (
    typeof publicId === 'string' &&
    COMMUNITY_GROUP_COVER_PUBLIC_ID_PATTERN.test(publicId)
  );
}

/**
 * IDOR guard for client-supplied cover ids: a non-empty coverPublicId
 * must live under pathshala-cbs/community-groups/ AND be contained in
 * the coverUrl it is registered with. Without this a member could
 * register another member's profile/post/review image as their group
 * cover and have the server delete it on cover replace/group delete.
 * Returns the validated publicId ('' when none).
 */
export function assertValidCommunityGroupCover(coverUrl, coverPublicId) {
  const publicId = String(coverPublicId || '').trim();
  if (!publicId) return '';
  if (
    !isCommunityGroupCoverPublicId(publicId) ||
    !String(coverUrl || '').includes(publicId)
  ) {
    throw ApiError.badRequest(
      'Cover publicId does not match cover URL',
      null,
      'INVALID_COVER_PUBLIC_ID'
    );
  }
  return publicId;
}

/** Delete a group cover from Cloudinary — guarded to the group folder. */
export async function deleteCommunityGroupCoverQuietly(publicId) {
  if (!isCommunityGroupCoverPublicId(publicId)) return;
  await cloudinaryProvider.deleteFile({ publicId }).catch(() => {});
}

function shapeGroup(group, membership) {
  if (!group) return null;
  const { coverPublicId: _coverPublicId, ...safeGroup } = group;
  return {
    ...safeGroup,
    id: String(group._id),
    owner: group.owner ? String(group.owner._id || group.owner) : null,
    createdBy: group.createdBy ? String(group.createdBy._id || group.createdBy) : null,
    myRole: membership?.role || null,
    myStatus: membership?.status || null,
    myNotificationSetting: membership?.notificationSetting || null,
    isMember: membership?.status === 'active',
  };
}

/** Limited preview a non-member may see of a private group. */
function shapeGroupPreview(group, membership) {
  return {
    id: String(group._id),
    name: group.name,
    slug: group.slug,
    coverUrl: group.coverUrl || '',
    memberCount: group.memberCount || 0,
    privacy: group.privacy,
    myRole: membership?.role || null,
    myStatus: membership?.status || null,
    isMember: false,
    preview: true,
  };
}

function shapeMember(row, viewerId) {
  const user = row.user && typeof row.user === 'object' ? row.user : null;
  const userId = String(user?._id || row.user);
  return {
    id: String(row._id),
    user: user
      ? {
          id: userId,
          fullName: user.fullName || null,
          username: user.username || null,
          avatarUrl: user.avatarUrl || '',
        }
      : { id: userId },
    role: row.role,
    status: row.status,
    joinedAt: row.joinedAt || null,
    createdAt: row.createdAt || null,
    ...(String(viewerId) === userId
      ? { notificationSetting: row.notificationSetting || 'all' }
      : {}),
  };
}

const paginationMeta = (page, limit, total) => ({
  page,
  limit,
  total,
  hasMore: page * limit < total,
});

/** Group posts expose BOTH pinnedInGroup and isPinned (same boolean:
 *  the in-group pin) so group and feed clients read one shape. */
function shapeGroupPost(post) {
  if (!post) return post;
  const pinned = Boolean(post.pinnedInGroup);
  return { ...post, pinnedInGroup: pinned, isPinned: pinned };
}

/** Members are scanned in cursor batches of this size (NOT a cap:
 *  every eligible member is notified, however large the group). */
export const GROUP_POST_NOTIFICATION_BATCH_SIZE = 500;
/** @deprecated Was the old 500-recipient fan-out cap; now the batch size. */
export const GROUP_POST_NOTIFICATION_FANOUT_CAP = GROUP_POST_NOTIFICATION_BATCH_SIZE;
const GROUP_POST_NOTIFICATION_CONCURRENCY = 25;

/**
 * Notify ALL active members about a newly published group post.
 * notificationSetting: 'all' always; 'highlights' only when the
 * author is group owner/admin (documented simplification of
 * "highlights" — no mention parsing here); 'off' never. Author
 * excluded. Members are paged with an _id cursor in batches of
 * GROUP_POST_NOTIFICATION_BATCH_SIZE so later joiners are included
 * (the old oldest-500 cap silently skipped them) and memory stays
 * bounded; sends within a batch run with bounded concurrency.
 * Idempotent per post+recipient, so approval/retry never
 * double-notifies. Returns the number of recipients processed.
 */
export async function notifyNewGroupPost(group, post, author) {
  if (!post || post.status !== 'published') return 0;
  // The post may have been deleted/rejected between publish and the
  // background job running; never notify about gone content.
  const current = await Post.findById(post._id).select('status deletedAt').lean();
  if (!current || current.deletedAt || current.status !== 'published') return 0;
  const authorId = String(post.authorId?._id || post.authorId);
  const authorIsAdmin = ['owner', 'admin'].includes(author?.role);
  const settings = authorIsAdmin ? ['all', 'highlights'] : ['all'];
  let processed = 0;
  let cursor = null;
  for (;;) {
    const members = await CommunityGroupMember.find({
      group: group._id,
      status: 'active',
      user: { $ne: authorId },
      notificationSetting: { $in: settings },
      ...(cursor ? { _id: { $gt: cursor } } : {}),
    })
      .select('user notificationSetting')
      .sort({ _id: 1 })
      .limit(GROUP_POST_NOTIFICATION_BATCH_SIZE)
      .lean();
    if (!members.length) break;
    for (let i = 0; i < members.length; i += GROUP_POST_NOTIFICATION_CONCURRENCY) {
      await Promise.all(
        members.slice(i, i + GROUP_POST_NOTIFICATION_CONCURRENCY).map((m) => {
          const recipientId = m.user?._id || m.user;
          return createNotification({
            recipientId,
            actorId: authorId,
            type: 'community_group_post',
            title: 'গ্রুপে নতুন পোস্ট / New group post',
            body: `${author?.username ? `@${author.username}` : 'A member'} posted in "${group.name}"`,
            link: `/posts/${post._id}`,
            idempotencyKey: `community-group-post:${post._id}:${recipientId}`,
            skipRateLimit: true,
          });
        })
      );
    }
    processed += members.length;
    if (members.length < GROUP_POST_NOTIFICATION_BATCH_SIZE) break;
    cursor = members[members.length - 1]._id;
  }
  return processed;
}

/**
 * Background fan-out: the publish/approve response must not wait for
 * notifying every group member. In-process setImmediate job (no
 * Redis/new deps, matching the single-instance deploy). Limitation:
 * a process restart mid-fan-out loses the remainder — recipients
 * already sent keep their idempotency keys, so a re-run would be
 * safe, but nothing re-queues automatically.
 */
const pendingGroupPostNotificationJobs = new Set();

export function scheduleGroupPostNotifications(group, post, author) {
  const job = new Promise((resolve) => {
    setImmediate(() => {
      notifyNewGroupPost(group, post, author)
        .catch((err) =>
          logger.warn('Group post notification fan-out failed:', err.message)
        )
        .finally(resolve);
    });
  });
  pendingGroupPostNotificationJobs.add(job);
  job.finally(() => pendingGroupPostNotificationJobs.delete(job));
  return job;
}

/** Await every scheduled fan-out (tests / graceful shutdown). */
export async function flushGroupPostNotificationJobs() {
  while (pendingGroupPostNotificationJobs.size) {
    await Promise.all([...pendingGroupPostNotificationJobs]);
  }
}

function shapeReport(report) {
  const obj = typeof report?.toObject === 'function' ? report.toObject() : { ...report };
  return { ...obj, id: String(obj._id) };
}

async function createGroupReport(reporterId, targetType, targetId, { reason, details = '' }) {
  const existing = await Report.findOne({
    reporterId,
    targetType,
    targetId,
    status: { $in: ['open', 'reviewing'] },
  }).lean();
  if (existing) {
    throw ApiError.conflict('You already have an open report for this content', 'DUPLICATE_REPORT');
  }
  const report = await Report.create({
    reporterId,
    targetType,
    targetId,
    reason,
    details: details || '',
  });
  return { report: shapeReport(report) };
}

async function loadGroup(slugOrId) {
  const key = String(slugOrId || '').trim().toLowerCase();
  const filter = mongoose.isValidObjectId(key)
    ? { deletedAt: null, $or: [{ slug: key }, { _id: key }] }
    : { slug: key, deletedAt: null };
  const group = await CommunityGroup.findOne(filter).select('+coverPublicId').lean();
  if (!group) throw ApiError.notFound('Group not found', 'GROUP_NOT_FOUND');
  return group;
}

async function membershipOf(groupId, userId) {
  if (!userId) return null;
  return CommunityGroupMember.findOne({ group: groupId, user: userId }).lean();
}

function requireActiveMember(membership, group) {
  if (membership?.status === 'banned') {
    throw ApiError.forbidden('You are banned from this group', 'GROUP_BANNED');
  }
  if (membership?.status !== 'active') {
    if (group?.privacy === 'private') {
      throw ApiError.forbidden('This is a private group', 'GROUP_PRIVATE');
    }
    throw ApiError.forbidden('You must be a group member', 'GROUP_MEMBERSHIP_REQUIRED');
  }
}

function requireGroupRole(membership, roles, message) {
  if (membership?.status !== 'active' || !roles.has(membership.role)) {
    throw ApiError.forbidden(message, 'GROUP_ADMIN_REQUIRED');
  }
}

async function recountMemberCount(groupId) {
  const memberCount = await CommunityGroupMember.countDocuments({
    group: groupId,
    status: 'active',
  });
  await CommunityGroup.updateOne({ _id: groupId }, { $set: { memberCount } });
  return memberCount;
}

async function notifyGroupAdmins(group, { actorId, type, title, body, idempotencyKey }) {
  const admins = await CommunityGroupMember.find({
    group: group._id,
    status: 'active',
    role: { $in: ['owner', 'admin'] },
  })
    .select('user')
    .lean();
  await Promise.all(
    admins
      .filter((a) => String(a.user?._id || a.user) !== String(actorId))
      .map((a) =>
        createNotification({
          recipientId: a.user?._id || a.user,
          actorId,
          type,
          title,
          body,
          link: `/community-groups/${group.slug}`,
          idempotencyKey: idempotencyKey
            ? `${idempotencyKey}:${a.user?._id || a.user}`
            : null,
        })
      )
  );
}

async function uniqueSlug(base) {
  let candidate = base;
  for (let i = 2; i <= 30; i += 1) {
    const exists = await CommunityGroup.exists({ slug: candidate });
    if (!exists) return candidate;
    candidate = `${base.slice(0, 84)}-${i}`;
  }
  return `${base.slice(0, 70)}-${Date.now().toString(36)}`;
}

export async function softDeleteGroup(group) {
  const now = new Date();
  const authorCounts = await Post.aggregate([
    { $match: { groupId: group._id, status: 'published', deletedAt: null } },
    { $group: { _id: '$authorId', count: { $sum: 1 } } },
  ]).catch(() => []);
  const postsResult = await Post.updateMany(
    { groupId: group._id, deletedAt: null },
    { $set: { deletedAt: now, pinnedInGroup: false } }
  );
  await CommunityGroup.updateOne(
    { _id: group._id },
    { $set: { deletedAt: now, memberCount: 0 } }
  );
  // adjustUserStat floors at 0, so a drifted postsCount never goes
  // negative when a whole group's posts are soft-deleted at once.
  await Promise.all(
    authorCounts.map((row) =>
      adjustUserStat(row._id, 'postsCount', -row.count).catch(() => {})
    )
  );
  await deleteCommunityGroupCoverQuietly(group.coverPublicId);
  return { deleted: true, postsDeleted: postsResult?.modifiedCount || 0 };
}

export const communityGroupService = {
  async createGroup(viewer, data) {
    const v = normalizeViewer(viewer);
    // Fail fast on a foreign/mismatched cover id (IDOR guard).
    const coverPublicId = assertValidCommunityGroupCover(data.coverUrl, data.coverPublicId);
    let slug;
    if (data.slug) {
      slug = data.slug;
      const exists = await CommunityGroup.exists({ slug });
      if (exists) {
        throw ApiError.conflict('This group slug is already taken', 'GROUP_SLUG_TAKEN');
      }
    } else {
      slug = await uniqueSlug(slugifyGroupName(data.name));
    }
    let group;
    try {
      group = await CommunityGroup.create({
        name: data.name,
        slug,
        description: data.description || '',
        coverUrl: data.coverUrl || '',
        coverPublicId,
        privacy: data.privacy || 'public',
        rules: data.rules || '',
        owner: v.id,
        createdBy: v.id,
        memberCount: 1,
        postApproval: Boolean(data.postApproval),
      });
    } catch (err) {
      if (err?.code === 11000) {
        throw ApiError.conflict('This group slug is already taken', 'GROUP_SLUG_TAKEN');
      }
      throw err;
    }
    const groupObj = typeof group.toObject === 'function' ? group.toObject() : group;
    try {
      await CommunityGroupMember.create({
        group: groupObj._id,
        user: v.id,
        role: 'owner',
        status: 'active',
        joinedAt: new Date(),
      });
    } catch (err) {
      await CommunityGroup.deleteOne({ _id: groupObj._id }).catch(() => {});
      throw err;
    }
    return shapeGroup(groupObj, { role: 'owner', status: 'active' });
  },

  async listGroups(viewer, { scope, q = '', page = 1, limit = 20 } = {}) {
    const v = normalizeViewer(viewer);
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
    const safePage = Math.max(1, Number(page) || 1);
    const nameFilter = q
      ? { name: { $regex: escapeRegex(String(q).trim().slice(0, 100)), $options: 'i' } }
      : {};

    const mine = async () => {
      const memberships = await CommunityGroupMember.find({
        user: v.id,
        status: { $in: ['active', 'pending', 'invited'] },
      }).lean();
      const byGroup = new Map(
        memberships.map((m) => [String(m.group?._id || m.group), m])
      );
      const filter = {
        _id: { $in: [...byGroup.keys()] },
        deletedAt: null,
        ...nameFilter,
      };
      const [groups, total] = await Promise.all([
        CommunityGroup.find(filter)
          .sort({ createdAt: -1, _id: -1 })
          .skip((safePage - 1) * safeLimit)
          .limit(safeLimit)
          .lean(),
        CommunityGroup.countDocuments(filter),
      ]);
      return {
        items: groups.map((g) => shapeGroup(g, byGroup.get(String(g._id)))),
        page: safePage,
        limit: safeLimit,
        total,
        hasMore: safePage * safeLimit < total,
      };
    };

    const discover = async () => {
      const banned = await CommunityGroupMember.find({ user: v.id, status: 'banned' })
        .select('group')
        .lean();
      const bannedIds = banned.map((m) => String(m.group?._id || m.group));
      const isSiteAdmin = ['super_admin', 'admin'].includes(v.role);
      const filter = {
        ...(isSiteAdmin ? {} : { privacy: 'public' }),
        deletedAt: null,
        ...(bannedIds.length ? { _id: { $nin: bannedIds } } : {}),
        ...nameFilter,
      };
      const [groups, total] = await Promise.all([
        CommunityGroup.find(filter)
          .sort({ memberCount: -1, createdAt: -1, _id: -1 })
          .skip((safePage - 1) * safeLimit)
          .limit(safeLimit)
          .lean(),
        CommunityGroup.countDocuments(filter),
      ]);
      const memberships = groups.length
        ? await CommunityGroupMember.find({
            group: { $in: groups.map((g) => g._id) },
            user: v.id,
          }).lean()
        : [];
      const byGroup = new Map(
        memberships.map((m) => [String(m.group?._id || m.group), m])
      );
      return {
        items: groups.map((g) => shapeGroup(g, byGroup.get(String(g._id)) || null)),
        page: safePage,
        limit: safeLimit,
        total,
        hasMore: safePage * safeLimit < total,
      };
    };

    if (scope === 'mine') return { scope, ...(await mine()) };
    if (scope === 'discover') return { scope, ...(await discover()) };
    const [mineResult, discoverResult] = await Promise.all([mine(), discover()]);
    const seen = new Set(mineResult.items.map((g) => g.id));
    return {
      scope: 'all',
      mine: mineResult,
      discover: discoverResult,
      items: [
        ...mineResult.items,
        ...discoverResult.items.filter((g) => !seen.has(g.id)),
      ],
      page: safePage,
      limit: safeLimit,
    };
  },

  async getGroup(viewer, slug) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    const membership = await membershipOf(group._id, v?.id);
    if (group.privacy === 'private' && membership?.status !== 'active') {
      return { group: shapeGroupPreview(group, membership) };
    }
    if (membership?.status === 'banned') {
      return { group: shapeGroupPreview(group, membership) };
    }
    return { group: shapeGroup(group, membership) };
  },

  async updateGroup(viewer, slug, updates) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    const membership = await membershipOf(group._id, v.id);
    requireGroupRole(membership, ADMIN_ROLES, 'Only group owners/admins can edit this group');
    const allowed = ['name', 'description', 'coverUrl', 'coverPublicId', 'privacy', 'rules', 'postApproval'];
    const setOps = {};
    for (const key of allowed) {
      if (updates[key] !== undefined) setOps[key] = updates[key];
    }
    if (setOps.coverUrl !== undefined || setOps.coverPublicId !== undefined) {
      // Validate the EFFECTIVE pair: a lone publicId must match the
      // stored coverUrl; a lone coverUrl that no longer contains the
      // stored publicId clears it (old image deleted below).
      const nextCoverUrl = setOps.coverUrl !== undefined ? setOps.coverUrl : group.coverUrl || '';
      const clientPublicId =
        setOps.coverPublicId !== undefined
          ? assertValidCommunityGroupCover(nextCoverUrl, setOps.coverPublicId)
          : undefined;
      if (
        clientPublicId &&
        clientPublicId !== group.coverPublicId &&
        !clientPublicId.startsWith(`${COMMUNITY_GROUP_COVER_PREFIX}${group._id}/`)
      ) {
        // Airtight: a new cover id may only come from POST /:slug/cover,
        // which uploads under this group's own folder. Another group's
        // cover id can never be registered here for later deletion.
        throw ApiError.badRequest(
          'Upload the group cover via the cover endpoint',
          null,
          'COVER_UPLOAD_REQUIRED'
        );
      }
      const nextPublicId =
        clientPublicId !== undefined
          ? clientPublicId
          : group.coverPublicId && nextCoverUrl.includes(group.coverPublicId)
            ? group.coverPublicId
            : '';
      setOps.coverUrl = nextCoverUrl;
      setOps.coverPublicId = nextPublicId;
    }
    const updated = await CommunityGroup.findOneAndUpdate(
      { _id: group._id, deletedAt: null },
      { $set: setOps },
      { new: true }
    ).lean();
    if (!updated) throw ApiError.notFound('Group not found', 'GROUP_NOT_FOUND');
    if (setOps.privacy !== undefined && setOps.privacy !== group.privacy) {
      // Keep denormalized Post.groupPrivacy in sync for feed filtering.
      await Post.updateMany(
        { groupId: group._id },
        { $set: { groupPrivacy: setOps.privacy } }
      );
    }
    if (group.coverPublicId && setOps.coverPublicId !== undefined && setOps.coverPublicId !== group.coverPublicId) {
      await deleteCommunityGroupCoverQuietly(group.coverPublicId);
    }
    return { group: shapeGroup(updated, membership) };
  },

  /**
   * Cover upload (owner/admin only): multipart image -> Cloudinary
   * folder pathshala-cbs/community-groups/<groupId>, served from its
   * CDN. Replaces coverUrl/coverPublicId atomically-ish and deletes
   * the previous cover (guarded to the community-groups folder).
   * The publicId itself is never returned to the client.
   */
  async uploadGroupCover(viewer, slug, file) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    const membership = await membershipOf(group._id, v.id);
    requireGroupRole(membership, ADMIN_ROLES, 'Only group owners/admins can change the group cover');
    if (!file?.buffer?.length) {
      throw ApiError.badRequest('Choose a cover image to upload', null, 'EMPTY_FILE');
    }
    if (!cloudinaryProvider.isConfigured()) {
      throw ApiError.serviceUnavailable(
        'Cloudinary is not configured on the server. Group covers are unavailable.',
        'CLOUDINARY_NOT_CONFIGURED'
      );
    }
    const uploaded = await cloudinaryProvider.uploadFile({
      buffer: file.buffer,
      folder: `${COMMUNITY_GROUP_COVER_PREFIX}${group._id}`,
      transformation: [
        { width: 1600, height: 600, crop: 'fill', gravity: 'auto' },
        { quality: 'auto', fetch_format: 'auto' },
      ],
    });
    let updated;
    try {
      updated = await CommunityGroup.findOneAndUpdate(
        { _id: group._id, deletedAt: null },
        { $set: { coverUrl: uploaded.url, coverPublicId: uploaded.publicId } },
        { new: true }
      ).lean();
      if (!updated) throw ApiError.notFound('Group not found', 'GROUP_NOT_FOUND');
    } catch (err) {
      await deleteCommunityGroupCoverQuietly(uploaded.publicId);
      throw err;
    }
    if (group.coverPublicId && group.coverPublicId !== uploaded.publicId) {
      await deleteCommunityGroupCoverQuietly(group.coverPublicId);
    }
    return { coverUrl: uploaded.url, group: shapeGroup(updated, membership) };
  },

  async deleteGroup(viewer, slug) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    const membership = await membershipOf(group._id, v.id);
    const isOwner = membership?.status === 'active' && membership.role === 'owner';
    const isSiteAdmin = ['super_admin', 'admin'].includes(v.role);
    if (!isOwner && !isSiteAdmin) {
      throw ApiError.forbidden('Only the group owner can delete this group', 'GROUP_OWNER_REQUIRED');
    }
    return softDeleteGroup(group);
  },

  async joinGroup(viewer, slug) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    const existing = await membershipOf(group._id, v.id);
    if (existing?.status === 'active') {
      return { status: 'active', alreadyMember: true, group: shapeGroup(group, existing) };
    }
    if (existing?.status === 'banned') {
      throw ApiError.forbidden('You are banned from this group', 'GROUP_BANNED');
    }
    if (existing?.status === 'pending') {
      return { status: 'pending', alreadyRequested: true, group: shapeGroupPreview(group, existing) };
    }
    if (existing?.status === 'invited') {
      const updated = await CommunityGroupMember.findOneAndUpdate(
        { _id: existing._id, status: 'invited' },
        { $set: { status: 'active', joinedAt: new Date() } },
        { new: true }
      ).lean();
      const memberCount = await recountMemberCount(group._id);
      return {
        status: 'active',
        group: shapeGroup({ ...group, memberCount }, updated || { ...existing, status: 'active' }),
      };
    }

    const status = group.privacy === 'private' ? 'pending' : 'active';
    let membership;
    try {
      membership = await CommunityGroupMember.create({
        group: group._id,
        user: v.id,
        role: 'member',
        status,
        joinedAt: status === 'active' ? new Date() : null,
      });
    } catch (err) {
      if (err?.code !== 11000) throw err;
      const raced = await membershipOf(group._id, v.id);
      return {
        status: raced?.status || status,
        alreadyMember: raced?.status === 'active',
        group: shapeGroup(group, raced),
      };
    }
    const membershipObj =
      typeof membership.toObject === 'function' ? membership.toObject() : membership;
    if (status === 'active') {
      const memberCount = await recountMemberCount(group._id);
      return { status, group: shapeGroup({ ...group, memberCount }, membershipObj) };
    }
    await notifyGroupAdmins(group, {
      actorId: v.id,
      type: 'community_group_join_request',
      title: 'গ্রুপে যোগদানের অনুরোধ / New group join request',
      body: `${v.username ? `@${v.username}` : 'A member'} wants to join "${group.name}"`,
      idempotencyKey: `community-group-join:${membershipObj._id}`,
    });
    return { status, group: shapeGroupPreview(group, membershipObj) };
  },

  /** Invited user accepts their own invite -> active member. */
  async acceptInvite(viewer, slug) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    const existing = await membershipOf(group._id, v.id);
    if (!existing) {
      throw ApiError.notFound('No invitation found for this group', 'GROUP_INVITE_NOT_FOUND');
    }
    if (existing.status === 'active') {
      return { status: 'active', accepted: true, alreadyMember: true, group: shapeGroup(group, existing) };
    }
    if (existing.status === 'banned') {
      throw ApiError.forbidden('You are banned from this group', 'GROUP_BANNED');
    }
    if (existing.status !== 'invited') {
      throw ApiError.conflict(
        'Only an invited member can accept an invitation',
        'GROUP_INVITE_NOT_PENDING'
      );
    }
    const updated = await CommunityGroupMember.findOneAndUpdate(
      { _id: existing._id, status: 'invited' },
      { $set: { status: 'active', joinedAt: new Date() } },
      { new: true }
    ).lean();
    const memberCount = await recountMemberCount(group._id);
    return {
      status: 'active',
      accepted: true,
      group: shapeGroup(
        { ...group, memberCount },
        updated || { ...existing, status: 'active' }
      ),
    };
  },

  async leaveGroup(viewer, slug) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    const membership = await membershipOf(group._id, v.id);
    if (!membership) throw ApiError.notFound('You are not a member of this group', 'GROUP_MEMBERSHIP_NOT_FOUND');
    if (membership.status === 'banned') {
      throw ApiError.forbidden('You are banned from this group', 'GROUP_BANNED');
    }
    if (membership.status === 'pending' || membership.status === 'invited') {
      await CommunityGroupMember.deleteOne({ _id: membership._id });
      return { left: true, cancelled: true };
    }
    if (membership.role === 'owner') {
      const activeCount = await CommunityGroupMember.countDocuments({
        group: group._id,
        status: 'active',
      });
      if (activeCount > 1) {
        throw ApiError.badRequest(
          'The group owner must transfer ownership or delete the group before leaving',
          null,
          'GROUP_OWNER_MUST_TRANSFER'
        );
      }
      const result = await softDeleteGroup(group);
      await CommunityGroupMember.deleteOne({ _id: membership._id });
      return { left: true, groupDeleted: true, ...result };
    }
    await CommunityGroupMember.deleteOne({ _id: membership._id });
    const memberCount = await recountMemberCount(group._id);
    return { left: true, memberCount };
  },

  async transferOwnership(viewer, slug, targetUserId) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    const membership = await membershipOf(group._id, v.id);
    if (membership?.status !== 'active' || membership.role !== 'owner') {
      throw ApiError.forbidden('Only the group owner can transfer ownership', 'GROUP_OWNER_REQUIRED');
    }
    if (String(targetUserId) === v.id) {
      throw ApiError.badRequest('You already own this group', null, 'GROUP_ALREADY_OWNER');
    }
    const target = await membershipOf(group._id, targetUserId);
    if (target?.status !== 'active') {
      throw ApiError.badRequest('Ownership can only be transferred to an active member', null, 'GROUP_TARGET_NOT_ACTIVE');
    }
    await CommunityGroupMember.updateOne(
      { _id: target._id },
      { $set: { role: 'owner' } }
    );
    await CommunityGroupMember.updateOne(
      { _id: membership._id },
      { $set: { role: 'admin' } }
    );
    const updated = await CommunityGroup.findOneAndUpdate(
      { _id: group._id },
      { $set: { owner: targetUserId } },
      { new: true }
    ).lean();
    await createNotification({
      recipientId: targetUserId,
      actorId: v.id,
      type: 'group_update',
      title: 'গ্রুপের মালিকানা হস্তান্তর / Group ownership transferred',
      body: `You are now the owner of "${group.name}"`,
      link: `/community-groups/${group.slug}`,
      idempotencyKey: `community-group-transfer:${group._id}:${targetUserId}:${Date.now()}`,
    });
    return { group: shapeGroup(updated || { ...group, owner: targetUserId }, { ...membership, role: 'admin' }) };
  },

  async listMembers(viewer, slug, { status, q = '', page = 1, limit = 50 } = {}) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    const membership = await membershipOf(group._id, v.id);
    if (membership?.status === 'banned') {
      throw ApiError.forbidden('You are banned from this group', 'GROUP_BANNED');
    }
    if (group.privacy === 'private' && membership?.status !== 'active') {
      throw ApiError.forbidden('This is a private group', 'GROUP_PRIVATE');
    }
    const wantedStatus = status || 'active';
    if (wantedStatus !== 'active') {
      requireGroupRole(
        membership,
        MOD_ROLES,
        'Only group owners/admins/moderators can view this member list'
      );
    }
    const safeLimit = Math.min(100, Math.max(1, Number(limit) || 50));
    const safePage = Math.max(1, Number(page) || 1);
    const filter = { group: group._id, status: wantedStatus };
    const query = String(q || '').trim().slice(0, 100);
    if (query) {
      const rx = { $regex: escapeRegex(query), $options: 'i' };
      const matchedUsers = await User.find({
        deletedAt: null,
        $or: [{ fullName: rx }, { username: rx }],
      })
        .select('_id')
        .limit(5000)
        .lean();
      filter.user = { $in: matchedUsers.map((u) => u._id) };
    }
    const sort = wantedStatus === 'active'
      ? { joinedAt: 1, _id: 1 }
      : { createdAt: 1, _id: 1 };
    const [rows, total] = await Promise.all([
      CommunityGroupMember.find(filter)
        .populate('user', 'fullName username avatarUrl')
        .sort(sort)
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit)
        .lean(),
      CommunityGroupMember.countDocuments(filter),
    ]);
    const meta = paginationMeta(safePage, safeLimit, total);
    return {
      items: rows.map((row) => shapeMember(row, v.id)),
      ...meta,
      meta,
    };
  },

  async updateMember(viewer, slug, targetUserId, updates) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    const actor = await membershipOf(group._id, v.id);

    // Members may change only their own notification setting.
    const keys = Object.keys(updates || {});
    if (
      String(targetUserId) === v.id &&
      keys.length === 1 &&
      keys[0] === 'notificationSetting'
    ) {
      if (actor?.status !== 'active') {
        throw ApiError.forbidden('You must be a group member', 'GROUP_MEMBERSHIP_REQUIRED');
      }
      const updated = await CommunityGroupMember.findOneAndUpdate(
        { _id: actor._id },
        { $set: { notificationSetting: updates.notificationSetting } },
        { new: true }
      )
        .populate('user', 'fullName username avatarUrl')
        .lean();
      return { member: shapeMember(updated || { ...actor, ...updates }, v.id) };
    }

    // An invited user may activate ONLY themselves (accepting their
    // own invite); nobody else can do it for them (see below).
    if (
      String(targetUserId) === v.id &&
      keys.length === 1 &&
      keys[0] === 'status' &&
      updates.status === 'active' &&
      actor?.status === 'invited'
    ) {
      const accepted = await this.acceptInvite(viewer, slug);
      return {
        member: {
          userId: v.id,
          user: { id: v.id },
          role: actor.role,
          status: 'active',
        },
        ...accepted,
      };
    }

    // Owner/admin/moderator manage member status (approve/ban/unban);
    // role changes stay owner/admin-only. Hierarchy checked below.
    requireGroupRole(actor, MOD_ROLES, 'Only group owners/admins/moderators can manage members');
    if (updates.role !== undefined) {
      requireGroupRole(actor, ADMIN_ROLES, 'Only group owners/admins can change member roles');
    }
    const target = await membershipOf(group._id, targetUserId);
    if (!target) throw ApiError.notFound('Member not found in this group', 'GROUP_MEMBER_NOT_FOUND');
    if (target.role === 'owner') {
      throw ApiError.forbidden('The group owner cannot be modified here; transfer ownership first', 'GROUP_OWNER_IMMUTABLE');
    }
    if ((ROLE_RANK[actor.role] || 0) <= (ROLE_RANK[target.role] || 0)) {
      throw ApiError.forbidden('You cannot act on a member with an equal or higher role', 'GROUP_ROLE_HIERARCHY');
    }
    if (updates.role === 'owner') {
      throw ApiError.badRequest('Use the transfer-ownership endpoint to make a new owner', null, 'GROUP_USE_TRANSFER');
    }

    const setOps = {};
    if (updates.role !== undefined) setOps.role = updates.role;
    if (updates.notificationSetting !== undefined) {
      if (String(targetUserId) !== v.id) {
        throw ApiError.forbidden('Members set their own notification setting', 'GROUP_NOTIFICATION_SETTING_OWN_ONLY');
      }
      setOps.notificationSetting = updates.notificationSetting;
    }
    let becameActive = false;
    if (updates.status !== undefined && updates.status !== target.status) {
      const from = target.status;
      const to = updates.status;
      // An invite can only be accepted by the invited user themself
      // (POST accept-invite / join / PATCH own status) — an admin
      // must not silently turn an invitee into a member.
      if (from === 'invited' && to === 'active' && String(targetUserId) !== v.id) {
        throw ApiError.forbidden(
          'Only the invited user can accept this invitation',
          'INVITE_ACCEPT_REQUIRED'
        );
      }
      // Unban does NOT restore membership: the row is deleted and
      // the user must rejoin / request again like anyone else.
      if (from === 'banned' && to === 'active') {
        await CommunityGroupMember.deleteOne({ _id: target._id });
        await recountMemberCount(group._id);
        return {
          member: { userId: String(targetUserId), status: 'removed' },
          unbanned: true,
          removed: true,
        };
      }
      const allowed =
        (to === 'active' && from === 'pending') ||
        (to === 'banned' && ['active', 'pending', 'invited'].includes(from));
      if (!allowed) {
        throw ApiError.badRequest(
          `Cannot change member status from ${from} to ${to}`,
          null,
          'GROUP_MEMBER_STATUS_TRANSITION_INVALID'
        );
      }
      setOps.status = to;
      if (to === 'active') {
        setOps.joinedAt = new Date();
        becameActive = from === 'pending';
      }
      if (to === 'banned') setOps.role = 'member';
    }
    if (!Object.keys(setOps).length) {
      const populated = await CommunityGroupMember.findOne({ _id: target._id })
        .populate('user', 'fullName username avatarUrl')
        .lean();
      return { member: shapeMember(populated || target, v.id) };
    }
    const updated = await CommunityGroupMember.findOneAndUpdate(
      { _id: target._id },
      { $set: setOps },
      { new: true }
    )
      .populate('user', 'fullName username avatarUrl')
      .lean();
    if (setOps.status) await recountMemberCount(group._id);
    if (becameActive) {
      await createNotification({
        recipientId: targetUserId,
        actorId: v.id,
        type: 'community_group_approved',
        title: 'গ্রুপে যোগদান অনুমোদিত / Group join approved',
        body: `Your request to join "${group.name}" was approved`,
        link: `/community-groups/${group.slug}`,
        idempotencyKey: `community-group-approved:${target._id}:${target.createdAt ? new Date(target.createdAt).getTime() : ''}`,
      });
    }
    return { member: shapeMember(updated || { ...target, ...setOps }, v.id) };
  },

  async removeMember(viewer, slug, targetUserId) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    const actor = await membershipOf(group._id, v.id);
    requireGroupRole(actor, ADMIN_ROLES, 'Only group owners/admins can remove members');
    if (String(targetUserId) === v.id) {
      throw ApiError.badRequest('Use the leave endpoint to leave the group', null, 'GROUP_USE_LEAVE');
    }
    const target = await membershipOf(group._id, targetUserId);
    if (!target) throw ApiError.notFound('Member not found in this group', 'GROUP_MEMBER_NOT_FOUND');
    if (target.role === 'owner') {
      throw ApiError.forbidden('The group owner cannot be removed', 'GROUP_OWNER_IMMUTABLE');
    }
    if ((ROLE_RANK[actor.role] || 0) <= (ROLE_RANK[target.role] || 0)) {
      throw ApiError.forbidden('You cannot act on a member with an equal or higher role', 'GROUP_ROLE_HIERARCHY');
    }
    await CommunityGroupMember.deleteOne({ _id: target._id });
    const memberCount = target.status === 'active'
      ? await recountMemberCount(group._id)
      : group.memberCount;
    return { removed: true, memberCount };
  },

  async inviteMembers(viewer, slug, userIds) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    const actor = await membershipOf(group._id, v.id);
    requireActiveMember(actor, group);
    if (group.privacy === 'private') {
      requireGroupRole(
        actor,
        MOD_ROLES,
        'Only group owners/admins/moderators can invite members to a private group'
      );
    }
    const uniqueIds = [...new Set(userIds.map(String))].filter((id) => id !== v.id);
    const [users, existing, blocks] = await Promise.all([
      User.find({ _id: { $in: uniqueIds }, deletedAt: null })
        .select('_id status')
        .lean(),
      CommunityGroupMember.find({ group: group._id, user: { $in: uniqueIds } }).lean(),
      UserBlock.find({
        $or: [
          { blockerId: v.id, blockedId: { $in: uniqueIds } },
          { blockerId: { $in: uniqueIds }, blockedId: v.id },
        ],
      })
        .select('blockerId blockedId')
        .lean(),
    ]);
    const userById = new Map(users.map((u) => [String(u._id), u]));
    const existingByUser = new Map(
      existing.map((m) => [String(m.user?._id || m.user), m])
    );
    const blockedIds = new Set(
      blocks.map((b) =>
        String(b.blockerId) === v.id ? String(b.blockedId) : String(b.blockerId)
      )
    );
    const invited = [];
    const skipped = [];
    for (const userId of uniqueIds) {
      const user = userById.get(userId);
      if (!user || user.status === 'banned' || user.status === 'suspended') {
        skipped.push({ userId, reason: 'unavailable' });
        continue;
      }
      if (blockedIds.has(userId)) {
        skipped.push({ userId, reason: 'blocked' });
        continue;
      }
      const current = existingByUser.get(userId);
      if (current) {
        skipped.push({ userId, reason: `already_${current.status}` });
        continue;
      }
      try {
        const created = await CommunityGroupMember.create({
          group: group._id,
          user: userId,
          role: 'member',
          status: 'invited',
          invitedBy: v.id,
        });
        invited.push(userId);
        const createdObj =
          typeof created.toObject === 'function' ? created.toObject() : created;
        await createNotification({
          recipientId: userId,
          actorId: v.id,
          type: 'community_group_invite',
          title: 'গ্রুপে আমন্ত্রণ / Group invitation',
          body: `${v.username ? `@${v.username}` : 'A member'} invited you to join "${group.name}"`,
          link: `/community-groups/${group.slug}`,
          idempotencyKey: `community-group-invite:${createdObj._id}`,
        });
      } catch (err) {
        if (err?.code !== 11000) throw err;
        skipped.push({ userId, reason: 'already_member' });
      }
    }
    return { invited, skipped };
  },

  async listPosts(viewer, slug, { status, page = 1, limit = 20 } = {}) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    const membership = await membershipOf(group._id, v.id);
    if (membership?.status === 'banned') {
      throw ApiError.forbidden('You are banned from this group', 'GROUP_BANNED');
    }
    if (group.privacy === 'private' && membership?.status !== 'active') {
      throw ApiError.forbidden('This is a private group', 'GROUP_PRIVATE');
    }
    const isGroupMod = membership?.status === 'active' && MOD_ROLES.has(membership.role);
    let statusCondition;
    if (status === 'pending') {
      // Approval queue for owner/admins/moderators; regular members
      // only ever see their own pending posts.
      statusCondition = isGroupMod
        ? { status: 'pending' }
        : { status: 'pending', authorId: v.id };
    } else if (status === 'published') {
      statusCondition = { status: 'published' };
    } else {
      statusCondition = {
        $or: [
          { status: 'published' },
          { status: 'pending', authorId: v.id },
        ],
      };
    }
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
    const safePage = Math.max(1, Number(page) || 1);
    const filter = {
      $and: [
        { groupId: group._id, deletedAt: null },
        statusCondition,
        ...(await hiddenAuthorConditions(v)),
      ],
    };
    const [rows, total] = await Promise.all([
      Post.find(filter)
        .populate('authorId', 'fullName username avatarUrl role')
        .populate('mediaIds', 'url providerFileId alt width height')
        .sort({ pinnedInGroup: -1, createdAt: -1, _id: -1 })
        .skip((safePage - 1) * safeLimit)
        .limit(safeLimit)
        .lean(),
      Post.countDocuments(filter),
    ]);
    const meta = paginationMeta(safePage, safeLimit, total);
    return {
      items: (await withViewerState(rows, v)).map(shapeGroupPost),
      ...meta,
      meta,
      nextCursor: null,
    };
  },

  async createGroupPost(viewer, slug, data) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    const membership = await membershipOf(group._id, v.id);
    requireActiveMember(membership, group);
    const needsApproval =
      group.postApproval && !MOD_ROLES.has(membership.role);
    const post = await postService.createPost(
      v.id,
      {
        content: data.content,
        postType: data.postType || 'general',
        category: data.category || 'general',
        // Group privacy is the access gate (feedAccess); the post's
        // own visibility stays public so public-group posts are
        // readable and private ones are member-only via groupId.
        visibility: 'public',
        status: needsApproval ? 'pending' : 'published',
        mediaIds: data.mediaIds || [],
        media: data.media || [],
        bookMeta: data.bookMeta,
        groupId: group._id,
        groupPrivacy: group.privacy,
      },
      v
    );
    if (!needsApproval) {
      // Background job: the response does not wait for fan-out.
      scheduleGroupPostNotifications(group, post, { ...v, role: membership.role });
    }
    if (needsApproval) {
      const mods = await CommunityGroupMember.find({
        group: group._id,
        status: 'active',
        role: { $in: ['owner', 'admin', 'moderator'] },
      })
        .select('user')
        .lean();
      await Promise.all(
        mods
          .filter((m) => String(m.user?._id || m.user) !== v.id)
          .map((m) =>
            createNotification({
              recipientId: m.user?._id || m.user,
              actorId: v.id,
              type: 'group_update',
              title: 'পোস্ট অনুমোদনের অপেক্ষায় / Post awaiting approval',
              body: `A post in "${group.name}" needs approval`,
              link: `/community-groups/${group.slug}`,
              idempotencyKey: `community-group-post-pending:${post._id}:${m.user?._id || m.user}`,
            })
          )
      );
    }
    return { post: shapeGroupPost((await withViewerState([post], v))[0]) };
  },

  async pinGroupPost(viewer, slug, postId, pinned) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    const membership = await membershipOf(group._id, v.id);
    requireGroupRole(
      membership,
      MOD_ROLES,
      'Only group owners/admins/moderators can pin posts'
    );
    if (!mongoose.isValidObjectId(postId)) {
      throw ApiError.badRequest('Invalid identifier format', null, 'INVALID_OBJECT_ID');
    }
    const post = await Post.findOne({
      _id: postId,
      groupId: group._id,
      deletedAt: null,
    })
      .select('_id pinnedInGroup status')
      .lean();
    if (!post) throw ApiError.notFound('Post not found', 'POST_NOT_FOUND');
    const next = typeof pinned === 'boolean' ? pinned : !post.pinnedInGroup;
    await Post.updateOne({ _id: postId }, { $set: { pinnedInGroup: next } });
    const updated = await Post.findOne({ _id: postId, groupId: group._id, deletedAt: null })
      .populate('authorId', 'fullName username avatarUrl role')
      .populate('mediaIds', 'url providerFileId alt width height')
      .lean();
    const shaped = shapeGroupPost(
      updated ? (await withViewerState([updated], v))[0] : { ...post, pinnedInGroup: next }
    );
    return {
      post: shaped,
      postId: String(postId),
      isPinned: next,
      pinnedInGroup: next,
    };
  },

  async approveGroupPost(viewer, slug, postId) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    const membership = await membershipOf(group._id, v.id);
    requireGroupRole(
      membership,
      MOD_ROLES,
      'Only group owners/admins/moderators can approve posts'
    );
    if (!mongoose.isValidObjectId(postId)) {
      throw ApiError.badRequest('Invalid identifier format', null, 'INVALID_OBJECT_ID');
    }
    await assertPostingAllowed(v, 'published');
    const post = await Post.findOneAndUpdate(
      { _id: postId, groupId: group._id, status: 'pending', deletedAt: null },
      { $set: { status: 'published' } },
      { new: true }
    ).lean();
    if (!post) {
      throw ApiError.notFound('Pending post not found', 'GROUP_PENDING_POST_NOT_FOUND');
    }
    await User.updateOne({ _id: post.authorId }, { $inc: { 'stats.postsCount': 1 } });
    await emitToFeedAudience(post, 'feed:new-post', {
      postId: String(post._id),
      authorId: String(post.authorId?._id || post.authorId),
      visibility: post.visibility,
      groupId: String(group._id),
    });
    await createNotification({
      recipientId: post.authorId,
      actorId: v.id,
      type: 'group_update',
      title: 'পোস্ট অনুমোদিত / Post approved',
      body: `Your post in "${group.name}" was approved`,
      link: `/posts/${post._id}`,
      idempotencyKey: `community-group-post-approved:${post._id}`,
    });
    const [authorMembership, authorUser] = await Promise.all([
      membershipOf(group._id, post.authorId),
      User.findById(post.authorId).select('username').lean(),
    ]);
    // Background job: the response does not wait for fan-out.
    scheduleGroupPostNotifications(group, post, {
      id: String(post.authorId?._id || post.authorId),
      role: authorMembership?.role || null,
      username: authorUser?.username || null,
    });
    return { post: shapeGroupPost((await withViewerState([post], v))[0]) };
  },

  async rejectGroupPost(viewer, slug, postId) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    const membership = await membershipOf(group._id, v.id);
    requireGroupRole(
      membership,
      MOD_ROLES,
      'Only group owners/admins/moderators can reject posts'
    );
    if (!mongoose.isValidObjectId(postId)) {
      throw ApiError.badRequest('Invalid identifier format', null, 'INVALID_OBJECT_ID');
    }
    const post = await Post.findOneAndUpdate(
      { _id: postId, groupId: group._id, status: 'pending', deletedAt: null },
      { $set: { deletedAt: new Date(), pinnedInGroup: false } },
      { new: true }
    ).lean();
    if (!post) {
      throw ApiError.notFound('Pending post not found', 'GROUP_PENDING_POST_NOT_FOUND');
    }
    await createNotification({
      recipientId: post.authorId,
      actorId: v.id,
      type: 'group_update',
      title: 'পোস্ট অনুমোদিত হয়নি / Post not approved',
      body: `Your post in "${group.name}" was not approved`,
      link: `/community-groups/${group.slug}`,
      idempotencyKey: `community-group-post-rejected:${post._id}`,
    });
    return { rejected: true, postId: String(postId) };
  },

  /** Report a group to site admins (existing Report model / admin queue). */
  async reportGroup(viewer, slug, data) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    const membership = await membershipOf(group._id, v.id);
    if (membership?.status === 'banned') {
      throw ApiError.forbidden('You are banned from this group', 'GROUP_BANNED');
    }
    if (group.privacy === 'private' && membership?.status !== 'active') {
      throw ApiError.forbidden('This is a private group', 'GROUP_PRIVATE');
    }
    return createGroupReport(v.id, 'community_group', group._id, data);
  },

  /** Report a published post inside a group to site admins. */
  async reportGroupPost(viewer, slug, postId, data) {
    const v = normalizeViewer(viewer);
    const group = await loadGroup(slug);
    if (!mongoose.isValidObjectId(postId)) {
      throw ApiError.badRequest('Invalid identifier format', null, 'INVALID_OBJECT_ID');
    }
    const post = await Post.findOne({
      _id: postId,
      groupId: group._id,
      status: 'published',
      deletedAt: null,
    }).lean();
    if (!post) throw ApiError.notFound('Post not found', 'POST_NOT_FOUND');
    // Same visibility gate as reading the post (private/banned -> 404).
    await assertCanViewPost(post, v);
    return createGroupReport(v.id, 'post', post._id, data);
  },
};
