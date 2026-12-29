import mongoose from 'mongoose';
import { canModerateMember, MEMBER_STATUS, ROLES } from '../constants/index.js';
import { Announcement } from '../models/Announcement.js';
import { AuditLog } from '../models/AuditLog.js';
import { BookReview } from '../models/BookReview.js';
import { Comment } from '../models/Comment.js';
import { CommunityGroup } from '../models/CommunityGroup.js';
import { CommunitySettings } from '../models/CommunitySettings.js';
import { Conversation } from '../models/Conversation.js';
import { DiscussionCategory } from '../models/DiscussionCategory.js';
import { Message } from '../models/Message.js';
import { ModerationAction } from '../models/ModerationAction.js';
import { Post } from '../models/Post.js';
import { Reaction } from '../models/Reaction.js';
import { Report } from '../models/Report.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';
import { disconnectUserSockets, emitToPost } from '../sockets/index.js';
import { countableCommentReactions, softDeleteCommentTree } from './comment.service.js';
import { adjustReactionsReceived } from './userStats.service.js';
import { notifyAnnouncement } from './notification.service.js';

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function pageResult(items, total, page, limit) {
  return { items, page, limit, total, hasMore: page * limit < total };
}

async function recordAudit(actor, action, targetType, targetId, metadata = {}, ipAddress = '') {
  await AuditLog.create({
    actorId: actor.id,
    actorRole: actor.role,
    action,
    targetType,
    targetId: targetId || null,
    metadata,
    ipAddress,
  });
}

async function recordModeration(actor, action, targetType, targetId, reason = '', metadata = {}) {
  await ModerationAction.create({
    actorId: actor.id,
    action,
    targetType,
    targetId,
    reason,
    metadata,
  });
}

async function auditAndModerate(actor, action, moderationAction, targetType, targetId, reason, metadata, ip) {
  await Promise.all([
    recordAudit(actor, action, targetType, targetId, { ...metadata, reason }, ip),
    recordModeration(actor, moderationAction, targetType, targetId, reason, metadata),
  ]);
}

function assertValidId(id) {
  if (!mongoose.isValidObjectId(id)) {
    throw ApiError.badRequest('Invalid identifier format', null, 'INVALID_OBJECT_ID');
  }
}

const MEMBER_PUBLIC_FIELDS =
  'fullName username avatarUrl coverUrl bio location interests favoriteGenres role status onboardingCompleted stats lastSeenAt createdAt updatedAt deletedAt';

export const adminService = {
  async dashboardStats() {
    const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [
      totalMembers,
      pendingMembers,
      suspendedMembers,
      totalPosts,
      totalComments,
      totalReviews,
      openReports,
      postsLast24h,
      newMembersLast24h,
      recentReports,
      pendingApprovals,
    ] = await Promise.all([
      User.countDocuments({ deletedAt: null }),
      User.countDocuments({ status: MEMBER_STATUS.PENDING, deletedAt: null }),
      User.countDocuments({ status: MEMBER_STATUS.SUSPENDED, deletedAt: null }),
      Post.countDocuments({ deletedAt: null }),
      Comment.countDocuments({ deletedAt: null }),
      BookReview.countDocuments({}).catch(() => 0),
      Report.countDocuments({ status: { $in: ['open', 'reviewing'] } }),
      Post.countDocuments({ deletedAt: null, createdAt: { $gte: since24h } }),
      User.countDocuments({ deletedAt: null, createdAt: { $gte: since24h } }),
      Report.find({ status: { $in: ['open', 'reviewing'] } })
        .populate('reporterId', 'fullName username avatarUrl')
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
      User.find({ status: MEMBER_STATUS.PENDING, deletedAt: null })
        .select(MEMBER_PUBLIC_FIELDS)
        .sort({ createdAt: -1 })
        .limit(5)
        .lean(),
    ]);
    return {
      stats: {
        totalMembers,
        pendingMembers,
        suspendedMembers,
        totalPosts,
        totalComments,
        totalReviews,
        openReports,
        postsLast24h,
        newMembersLast24h,
      },
      queues: { pendingApprovals, recentReports },
    };
  },

  async analytics(days = 30) {
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    const daily = (Model, extra = {}) =>
      Model.aggregate([
        { $match: { createdAt: { $gte: since }, ...extra } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
            count: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, date: '$_id', count: 1 } },
      ]);
    const [
      memberGrowth,
      postGrowth,
      commentGrowth,
      postsByType,
      postsByCategory,
      membersByRole,
      membersByStatus,
      reportsByStatus,
      // Aggregate counts only — admin never reads private message content.
      conversationCount,
      messageCount,
    ] = await Promise.all([
      daily(User, { deletedAt: null }),
      daily(Post, { deletedAt: null }),
      daily(Comment, { deletedAt: null }),
      Post.aggregate([
        { $match: { deletedAt: null } },
        { $group: { _id: '$postType', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $project: { _id: 0, postType: '$_id', count: 1 } },
      ]),
      Post.aggregate([
        { $match: { deletedAt: null } },
        { $group: { _id: '$category', count: { $sum: 1 } } },
        { $sort: { count: -1 } },
        { $limit: 20 },
        { $project: { _id: 0, category: '$_id', count: 1 } },
      ]),
      User.aggregate([
        { $match: { deletedAt: null } },
        { $group: { _id: '$role', count: { $sum: 1 } } },
        { $project: { _id: 0, role: '$_id', count: 1 } },
      ]),
      User.aggregate([
        { $match: { deletedAt: null } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
        { $project: { _id: 0, status: '$_id', count: 1 } },
      ]),
      Report.aggregate([
        { $group: { _id: '$status', count: { $sum: 1 } } },
        { $project: { _id: 0, status: '$_id', count: 1 } },
      ]),
      Conversation.countDocuments({}).catch(() => 0),
      Message.countDocuments({}).catch(() => 0),
    ]);
    return {
      days,
      memberGrowth,
      postGrowth,
      commentGrowth,
      postsByType,
      postsByCategory,
      membersByRole,
      membersByStatus,
      reportsByStatus,
      messaging: { conversationCount, messageCount },
    };
  },

  async listMembers({ page, limit, search, status, role }) {
    const filter = { deletedAt: null };
    if (status) filter.status = status;
    if (role) filter.role = role;
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ fullName: rx }, { username: rx }];
    }
    const [items, total] = await Promise.all([
      User.find(filter)
        .select(MEMBER_PUBLIC_FIELDS)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);
    return pageResult(items, total, page, limit);
  },

  async transitionMemberStatus(actor, memberId, toStatus, reason, ip) {
    assertValidId(memberId);
    if (String(actor.id) === String(memberId)) {
      throw ApiError.forbidden('You cannot change your own member status', 'SELF_ACTION_FORBIDDEN');
    }
    const member = await User.findOne({ _id: memberId, deletedAt: null });
    if (!member) throw ApiError.notFound('Member not found');
    if (!canModerateMember(actor.role, member.role)) {
      throw ApiError.forbidden(
        'You cannot change the status of a member with an equal or higher role',
        'ROLE_FORBIDDEN'
      );
    }
    const allowed = {
      [MEMBER_STATUS.ACTIVE]: [MEMBER_STATUS.PENDING, MEMBER_STATUS.SUSPENDED, MEMBER_STATUS.BANNED],
      [MEMBER_STATUS.SUSPENDED]: [MEMBER_STATUS.ACTIVE, MEMBER_STATUS.PENDING],
      [MEMBER_STATUS.BANNED]: [MEMBER_STATUS.ACTIVE, MEMBER_STATUS.SUSPENDED],
    };
    if (member.status === toStatus) {
      throw ApiError.conflict(`Member is already ${toStatus}`, 'STATUS_UNCHANGED');
    }
    if (!(allowed[toStatus] || []).includes(member.status)) {
      throw ApiError.badRequest(
        `Cannot move member from ${member.status} to ${toStatus}`,
        null,
        'INVALID_STATUS_TRANSITION'
      );
    }
    const fromStatus = member.status;
    member.status = toStatus;
    await member.save();
    if (toStatus !== MEMBER_STATUS.ACTIVE) {
      // Ban/suspend must cut live sockets too, not just future logins.
      disconnectUserSockets(member._id, `account_${toStatus}`);
    }
    const actionMap = {
      [MEMBER_STATUS.ACTIVE]:
        fromStatus === MEMBER_STATUS.PENDING ? 'member_approved' : 'member_restored',
      [MEMBER_STATUS.SUSPENDED]: 'member_suspended',
      [MEMBER_STATUS.BANNED]: 'member_banned',
    };
    await auditAndModerate(
      actor,
      `MEMBER_STATUS_${toStatus.toUpperCase()}`,
      actionMap[toStatus],
      'user',
      member._id,
      reason,
      { fromStatus, toStatus },
      ip
    );
    return User.findById(member._id).select(MEMBER_PUBLIC_FIELDS).lean();
  },

  async changeMemberRole(actor, memberId, role, reason, ip) {
    assertValidId(memberId);
    if (String(actor.id) === String(memberId)) {
      throw ApiError.forbidden('You cannot change your own role', 'SELF_ACTION_FORBIDDEN');
    }
    const member = await User.findOne({ _id: memberId, deletedAt: null });
    if (!member) throw ApiError.notFound('Member not found');
    if (actor.role !== ROLES.SUPER_ADMIN) {
      throw ApiError.forbidden('Only a super admin can change roles', 'ROLE_FORBIDDEN');
    }
    const fromRole = member.role;
    if (fromRole === role) throw ApiError.conflict('Member already has this role', 'ROLE_UNCHANGED');
    if (fromRole === ROLES.SUPER_ADMIN && role !== ROLES.SUPER_ADMIN) {
      const superAdmins = await User.countDocuments({ role: ROLES.SUPER_ADMIN, deletedAt: null });
      if (superAdmins <= 1) {
        throw ApiError.forbidden('Cannot demote the last super admin', 'LAST_SUPER_ADMIN');
      }
    }
    member.role = role;
    await member.save();
    // Live sockets carry the old role; force a reconnect with the new one.
    disconnectUserSockets(member._id, 'role_changed');
    await auditAndModerate(
      actor,
      'MEMBER_ROLE_CHANGED',
      'member_role_changed',
      'user',
      member._id,
      reason,
      { fromRole, toRole: role },
      ip
    );
    return User.findById(member._id).select(MEMBER_PUBLIC_FIELDS).lean();
  },

  async listPosts({ page, limit, search, state, category }) {
    const filter = {};
    if (state === 'active') filter.deletedAt = null;
    if (state === 'removed') filter.deletedAt = { $ne: null };
    if (category) filter.category = category;
    if (search) filter.content = new RegExp(escapeRegex(search), 'i');
    const [items, total] = await Promise.all([
      Post.find(filter)
        .populate('authorId', 'fullName username avatarUrl role status')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Post.countDocuments(filter),
    ]);
    return pageResult(items, total, page, limit);
  },

  async moderatePost(actor, postId, action, reason, ip) {
    assertValidId(postId);
    const post = await Post.findById(postId);
    if (!post) throw ApiError.notFound('Post not found');
    if (action === 'remove') {
      if (post.deletedAt) throw ApiError.conflict('Post is already removed', 'ALREADY_REMOVED');
      post.deletedAt = new Date();
      post.isPinned = false;
    } else if (action === 'restore') {
      if (!post.deletedAt) throw ApiError.conflict('Post is not removed', 'NOT_REMOVED');
      post.deletedAt = null;
    } else if (action === 'pin' || action === 'unpin') {
      if (post.deletedAt) throw ApiError.badRequest('Removed posts cannot be pinned', null, 'POST_REMOVED');
      post.isPinned = action === 'pin';
    }
    await post.save();
    // Keep author postsCount in sync (mirrors postService.deletePost);
    // reactionsReceived moves with it by the post's countable
    // reactions (everyone's except the author's own).
    if (post.status === 'published' && (action === 'remove' || action === 'restore')) {
      const delta = action === 'remove' ? -1 : 1;
      await User.updateOne(
        { _id: post.authorId },
        { $inc: { 'stats.postsCount': delta } }
      );
      const countable = await Reaction.countDocuments({
        postId: post._id,
        userId: { $ne: post.authorId },
      });
      await adjustReactionsReceived(post.authorId, delta * countable);
    }
    const moderationAction = {
      remove: 'post_removed',
      restore: 'post_restored',
      pin: 'post_pinned',
      unpin: 'post_unpinned',
    }[action];
    await auditAndModerate(
      actor,
      `POST_${action.toUpperCase()}`,
      moderationAction,
      'post',
      post._id,
      reason,
      {},
      ip
    );
    return post.toObject();
  },

  async listComments({ page, limit, search, state }) {
    const filter = {};
    if (state === 'active') filter.deletedAt = null;
    if (state === 'removed') filter.deletedAt = { $ne: null };
    if (search) filter.content = new RegExp(escapeRegex(search), 'i');
    const [items, total] = await Promise.all([
      Comment.find(filter)
        .populate('authorId', 'fullName username avatarUrl role status')
        .populate('postId', 'content category')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Comment.countDocuments(filter),
    ]);
    return pageResult(items, total, page, limit);
  },

  async moderateComment(actor, commentId, action, reason, ip) {
    assertValidId(commentId);
    const comment = await Comment.findById(commentId);
    if (!comment) throw ApiError.notFound('Comment not found');
    let cascade = null;
    if (action === 'remove') {
      if (comment.deletedAt) throw ApiError.conflict('Comment is already removed', 'ALREADY_REMOVED');
      // Same cascade as commentService.deleteComment: removing a parent
      // soft-deletes its replies too, counts drop by 1 + replies.
      cascade = await softDeleteCommentTree(comment);
      emitToPost(comment.postId, 'post:comment_deleted', {
        postId: String(comment.postId),
        commentId: String(comment._id),
        parentCommentId: comment.parentCommentId ? String(comment.parentCommentId) : null,
        deletedCount: cascade.deletedCount,
        deletedCommentIds: cascade.deletedIds,
        deletedReplyIds: cascade.deletedReplyIds,
      });
    } else {
      if (!comment.deletedAt) throw ApiError.conflict('Comment is not removed', 'NOT_REMOVED');
      comment.deletedAt = null;
      await comment.save();
      // Restore brings back this comment only; replies removed with it
      // stay removed, so counts rise by exactly 1. Its reactions count
      // toward the author's reactionsReceived again too.
      const countable = await countableCommentReactions(comment._id, comment.authorId);
      await Promise.all([
        Post.updateOne({ _id: comment.postId }, { $inc: { commentCount: 1 } }),
        User.updateOne({ _id: comment.authorId }, { $inc: { 'stats.commentsCount': 1 } }),
        adjustReactionsReceived(comment.authorId, countable),
        ...(comment.parentCommentId
          ? [Comment.updateOne({ _id: comment.parentCommentId }, { $inc: { replyCount: 1 } })]
          : []),
      ]);
    }
    await auditAndModerate(
      actor,
      `COMMENT_${action.toUpperCase()}`,
      action === 'remove' ? 'comment_removed' : 'comment_restored',
      'comment',
      comment._id,
      reason,
      {
        postId: String(comment.postId),
        ...(cascade ? { deletedCount: cascade.deletedCount } : {}),
      },
      ip
    );
    // deletedCount mirrors the post:comment_deleted socket payload and
    // commentService.deleteComment's return (1 + cascaded replies).
    return {
      ...comment.toObject(),
      ...(cascade
        ? { deletedCount: cascade.deletedCount, deletedReplyIds: cascade.deletedReplyIds }
        : {}),
    };
  },

  async createReport(reporterId, data) {
    assertValidId(data.targetId);
    if (data.targetType === 'user' && String(reporterId) === String(data.targetId)) {
      throw ApiError.badRequest('You cannot report yourself', null, 'SELF_REPORT_FORBIDDEN');
    }
    const Model = { post: Post, comment: Comment, user: User, community_group: CommunityGroup }[data.targetType];
    const target = await Model.findById(data.targetId).select('_id').lean();
    if (!target) throw ApiError.notFound('Reported content not found');
    const existing = await Report.findOne({
      reporterId,
      targetType: data.targetType,
      targetId: data.targetId,
      status: { $in: ['open', 'reviewing'] },
    }).lean();
    if (existing) {
      throw ApiError.conflict('You already have an open report for this content', 'DUPLICATE_REPORT');
    }
    return Report.create({ reporterId, ...data });
  },

  /** Dedicated admin view of community groups (incl. private/removed). */
  async listCommunityGroups({ page, limit, search, privacy, state }) {
    const filter = {};
    if (state === 'active') filter.deletedAt = null;
    if (state === 'removed') filter.deletedAt = { $ne: null };
    if (privacy) filter.privacy = privacy;
    if (search) {
      const rx = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ name: rx }, { slug: rx }, { description: rx }];
    }
    const [rows, total] = await Promise.all([
      CommunityGroup.find(filter)
        .populate('owner', 'fullName username avatarUrl')
        .populate('createdBy', 'fullName username avatarUrl')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      CommunityGroup.countDocuments(filter),
    ]);
    // coverPublicId is select:false; strip defensively anyway.
    const items = rows.map(({ coverPublicId: _coverPublicId, ...group }) => group);
    return pageResult(items, total, page, limit);
  },

  async listReports({ page, limit, status, targetType, reason }) {
    const filter = {};
    if (status) filter.status = status;
    if (targetType) filter.targetType = targetType;
    if (reason) filter.reason = reason;
    const [items, total] = await Promise.all([
      Report.find(filter)
        .populate('reporterId', 'fullName username avatarUrl')
        .populate('reviewedBy', 'fullName username avatarUrl')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Report.countDocuments(filter),
    ]);
    return pageResult(items, total, page, limit);
  },

  async reviewReport(actor, reportId, status, resolutionNote, ip) {
    assertValidId(reportId);
    const report = await Report.findById(reportId);
    if (!report) throw ApiError.notFound('Report not found');
    if (!['open', 'reviewing'].includes(report.status)) {
      throw ApiError.conflict(`Report is already ${report.status}`, 'REPORT_CLOSED');
    }
    report.status = status;
    report.reviewedBy = actor.id;
    report.reviewedAt = new Date();
    report.resolutionNote = resolutionNote || '';
    await report.save();
    await auditAndModerate(
      actor,
      `REPORT_${status.toUpperCase()}`,
      status === 'resolved' ? 'report_resolved' : 'report_dismissed',
      'report',
      report._id,
      resolutionNote,
      { targetType: report.targetType, targetId: String(report.targetId) },
      ip
    );
    return report.toObject();
  },

  async listCategories() {
    const items = await DiscussionCategory.find({}).sort({ order: 1, nameEn: 1 }).lean();
    return { items };
  },

  async createCategory(actor, data, ip) {
    const category = await DiscussionCategory.create(data);
    await recordAudit(actor, 'CATEGORY_CREATED', 'category', category._id, { slug: category.slug }, ip);
    return category.toObject();
  },

  async updateCategory(actor, categoryId, data, ip) {
    assertValidId(categoryId);
    const category = await DiscussionCategory.findByIdAndUpdate(
      categoryId,
      { $set: data },
      { new: true, runValidators: true }
    ).lean();
    if (!category) throw ApiError.notFound('Category not found');
    await recordAudit(actor, 'CATEGORY_UPDATED', 'category', category._id, { fields: Object.keys(data) }, ip);
    return category;
  },

  async deleteCategory(actor, categoryId, ip) {
    assertValidId(categoryId);
    const category = await DiscussionCategory.findByIdAndDelete(categoryId).lean();
    if (!category) throw ApiError.notFound('Category not found');
    await recordAudit(actor, 'CATEGORY_DELETED', 'category', category._id, { slug: category.slug }, ip);
    return { deleted: true, id: String(category._id) };
  },

  async reorderCategories(actor, items, ip) {
    await Promise.all(
      items.map((item) =>
        DiscussionCategory.updateOne({ _id: item.id }, { $set: { order: item.order } })
      )
    );
    await recordAudit(actor, 'CATEGORIES_REORDERED', 'category', null, { count: items.length }, ip);
    return this.listCategories();
  },

  async toggleCategory(actor, categoryId, ip) {
    assertValidId(categoryId);
    const category = await DiscussionCategory.findById(categoryId);
    if (!category) throw ApiError.notFound('Category not found');
    category.isActive = !category.isActive;
    await category.save();
    await recordAudit(
      actor,
      'CATEGORY_TOGGLED',
      'category',
      category._id,
      { isActive: category.isActive },
      ip
    );
    return category.toObject();
  },

  async listAnnouncements({ page, limit }) {
    const [items, total] = await Promise.all([
      Announcement.find({})
        .populate('createdBy', 'fullName username avatarUrl')
        .sort({ isPinned: -1, createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      Announcement.countDocuments({}),
    ]);
    return pageResult(items, total, page, limit);
  },

  async createAnnouncement(actor, data, ip) {
    const announcement = await Announcement.create({
      ...data,
      createdBy: actor.id,
      updatedBy: actor.id,
      publishedAt: data.status === 'published' ? new Date() : null,
    });
    await recordAudit(actor, 'ANNOUNCEMENT_CREATED', 'announcement', announcement._id, { status: announcement.status }, ip);
    if (announcement.status === 'published') {
      await notifyAnnouncement({ announcement, actorId: actor.id });
    }
    return announcement.toObject();
  },

  async updateAnnouncement(actor, announcementId, data, ip) {
    assertValidId(announcementId);
    const announcement = await Announcement.findById(announcementId);
    if (!announcement) throw ApiError.notFound('Announcement not found');
    const wasPublished = announcement.status === 'published';
    Object.assign(announcement, data, { updatedBy: actor.id });
    if (data.status === 'published' && !announcement.publishedAt) {
      announcement.publishedAt = new Date();
    }
    if (data.status === 'scheduled' && !announcement.scheduledAt) {
      throw ApiError.badRequest('scheduledAt is required for scheduled announcements', null, 'SCHEDULE_REQUIRED');
    }
    await announcement.save();
    await recordAudit(actor, 'ANNOUNCEMENT_UPDATED', 'announcement', announcement._id, { fields: Object.keys(data) }, ip);
    // Notify only on the transition into published; notifyAnnouncement
    // is idempotent per announcement+recipient if this ever re-runs.
    if (!wasPublished && announcement.status === 'published') {
      await notifyAnnouncement({ announcement, actorId: actor.id });
    }
    return announcement.toObject();
  },

  async deleteAnnouncement(actor, announcementId, ip) {
    assertValidId(announcementId);
    const announcement = await Announcement.findByIdAndDelete(announcementId).lean();
    if (!announcement) throw ApiError.notFound('Announcement not found');
    await recordAudit(actor, 'ANNOUNCEMENT_DELETED', 'announcement', announcement._id, {}, ip);
    return { deleted: true, id: String(announcement._id) };
  },

  async toggleAnnouncementPin(actor, announcementId, ip) {
    assertValidId(announcementId);
    const announcement = await Announcement.findById(announcementId);
    if (!announcement) throw ApiError.notFound('Announcement not found');
    announcement.isPinned = !announcement.isPinned;
    announcement.updatedBy = actor.id;
    await announcement.save();
    await recordAudit(
      actor,
      announcement.isPinned ? 'ANNOUNCEMENT_PINNED' : 'ANNOUNCEMENT_UNPINNED',
      'announcement',
      announcement._id,
      {},
      ip
    );
    return announcement.toObject();
  },

  async getSettings() {
    const settings = await CommunitySettings.findOneAndUpdate(
      { key: 'default' },
      { $setOnInsert: { key: 'default' } },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    ).lean();
    return settings;
  },

  async updateSettings(actor, data, ip) {
    const settings = await CommunitySettings.findOneAndUpdate(
      { key: 'default' },
      { $set: { ...data, updatedBy: actor.id } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    ).lean();
    await recordAudit(actor, 'SETTINGS_UPDATED', 'settings', settings._id, { fields: Object.keys(data) }, ip);
    return settings;
  },

  async listAuditLogs({ page, limit, action, actorId, targetType }) {
    const filter = {};
    if (action) filter.action = action;
    if (actorId) filter.actorId = actorId;
    if (targetType) filter.targetType = targetType;
    const [items, total] = await Promise.all([
      AuditLog.find(filter)
        .populate('actorId', 'fullName username avatarUrl role')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      AuditLog.countDocuments(filter),
    ]);
    return pageResult(items, total, page, limit);
  },

  async listModerationActions({ page, limit }) {
    const [items, total] = await Promise.all([
      ModerationAction.find({})
        .populate('actorId', 'fullName username avatarUrl role')
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .lean(),
      ModerationAction.countDocuments({}),
    ]);
    return pageResult(items, total, page, limit);
  },
};
