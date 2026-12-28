import mongoose from 'mongoose';
import { Follow } from '../models/Follow.js';
import { Notification } from '../models/Notification.js';
import { User } from '../models/User.js';
import { emitToUser, refreshPresenceForUser } from '../sockets/index.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';
import {
  FOLLOW_BACK_SYSTEM_MESSAGE,
  messagingService,
} from './messaging.service.js';

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Viewer-relative follow flags for a set of member ids, in one query:
 * isFollowing (viewer -> member), followsMe (member -> viewer), isMutual.
 * Anonymous viewers get all-false flags.
 */
async function followFlagsFor(viewerId, memberIds) {
  const flags = new Map(
    memberIds.map((id) => [
      String(id),
      { isFollowing: false, followsMe: false, isMutual: false },
    ])
  );
  if (!viewerId || !memberIds.length) return flags;
  const ids = memberIds.map(String).filter((id) => id !== String(viewerId));
  if (!ids.length) return flags;
  const rows = await Follow.find({
    $or: [
      { followerId: viewerId, followingId: { $in: ids } },
      { followerId: { $in: ids }, followingId: viewerId },
    ],
  })
    .select('followerId followingId')
    .lean();
  for (const row of rows) {
    if (String(row.followerId) === String(viewerId)) {
      const f = flags.get(String(row.followingId));
      if (f) f.isFollowing = true;
    } else {
      const f = flags.get(String(row.followerId));
      if (f) f.followsMe = true;
    }
  }
  for (const f of flags.values()) f.isMutual = f.isFollowing && f.followsMe;
  return flags;
}

async function createNotification({ recipientId, actorId, type, title, body, link }) {
  const notification = await Notification.create({
    recipientId,
    actorId,
    type,
    title,
    body,
    link,
  });
  emitToUser(recipientId, 'notification:new', { notification });
  return notification;
}

/**
 * A follow just became mutual: open the direct conversation (gate bypassed
 * internally — eligibility is exactly this event), drop the welcome system
 * message, and notify BOTH members with a Chat link. Failures are logged,
 * never thrown: the follow itself already succeeded, and surfacing a 500
 * would make the client retry into an unfollow.
 */
async function celebrateMutualFollow(actorId, targetId) {
  try {
    const conversation = await messagingService.ensureDirectConversation(actorId, targetId);
    const conversationId = String(conversation._id);
    await messagingService.postSystemMessage(
      conversationId,
      actorId,
      FOLLOW_BACK_SYSTEM_MESSAGE
    );
    const link = `/messages?conversation=${conversationId}`;
    const title = '🎉 নতুন বন্ধু যুক্ত হয়েছেন! / You have a new friend!';
    const body =
      'এখন আপনারা Messenger-এ চ্যাট করতে পারবেন। / You can now chat on Messenger.';
    await Promise.all([
      createNotification({
        recipientId: actorId,
        actorId: targetId,
        type: 'follow_back',
        title,
        body,
        link,
      }),
      createNotification({
        recipientId: targetId,
        actorId,
        type: 'follow_back',
        title,
        body,
        link,
      }),
    ]);
    return conversationId;
  } catch (err) {
    logger.error('Mutual-follow celebration failed', err);
    return null;
  }
}

export const userService = {
  async listMembers({ q = '', interest = '', genre = '', sort = 'recent', page = 1, limit = 12, viewerId = null }) {
    const filter = { deletedAt: null, status: 'active' };
    if (q.trim()) {
      const rx = new RegExp(escapeRegex(q.trim()), 'i');
      filter.$or = [{ fullName: rx }, { username: rx }];
    }
    if (interest) filter.interests = interest;
    if (genre) filter.favoriteGenres = genre;

    const sortSpec =
      sort === 'popular'
        ? { 'stats.followersCount': -1, createdAt: -1 }
        : { createdAt: -1 };

    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      User.find(filter)
        .select('fullName username avatarUrl bio interests favoriteGenres role stats createdAt privacy.showLocation location')
        .sort(sortSpec)
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
    ]);

    const flags = await followFlagsFor(viewerId, items.map((u) => u._id));
    const safeItems = items.map((u) => {
      if (!u.privacy?.showLocation) delete u.location;
      delete u.privacy;
      return { ...u, ...flags.get(String(u._id)) };
    });

    return { items: safeItems, page, limit, total, hasMore: skip + items.length < total };
  },

  async getPublicProfile(idOrUsername, viewerId = null) {
    const isId = mongoose.isValidObjectId(idOrUsername);
    const query = isId
      ? { _id: idOrUsername, deletedAt: null }
      : { username: String(idOrUsername).toLowerCase(), deletedAt: null };

    const user = await User.findOne(query)
      .select('fullName username avatarUrl coverUrl bio location interests favoriteGenres role status stats privacy createdAt')
      .lean();

    if (!user) throw ApiError.notFound('Member not found', 'MEMBER_NOT_FOUND');

    if (!user.privacy?.showLocation) delete user.location;
    const flags = await followFlagsFor(viewerId, [user._id]);
    return { ...user, ...flags.get(String(user._id)) };
  },

  async updateOwnProfile(userId, allowedData) {
    const update = {};
    const fields = ['fullName', 'username', 'bio', 'location', 'avatarUrl', 'coverUrl', 'interests', 'favoriteGenres', 'onboardingCompleted'];
    for (const field of fields) {
      if (allowedData[field] !== undefined) update[field] = allowedData[field];
    }
    if (allowedData.acceptGuidelines) {
      update.acceptedGuidelinesAt = new Date();
    }

    const updated = await User.findOneAndUpdate(
      { _id: userId, deletedAt: null },
      { $set: update },
      { new: true, runValidators: true }
    )
      .select('fullName username avatarUrl coverUrl bio location interests favoriteGenres role status onboardingCompleted privacy stats')
      .lean();

    if (!updated) throw ApiError.notFound('User not found');
    return updated;
  },

  async updateSettings(userId, allowedPrivacy) {
    const setOps = {};
    for (const [key, val] of Object.entries(allowedPrivacy)) {
      if (typeof val === 'boolean') setOps[`privacy.${key}`] = val;
    }

    const updated = await User.findOneAndUpdate(
      { _id: userId, deletedAt: null },
      { $set: setOps },
      { new: true }
    )
      .select('privacy')
      .lean();

    if (!updated) throw ApiError.notFound('User not found');
    // Presence privacy takes effect on live sockets immediately, not on
    // the next reconnect (partners get a corrected presence:update).
    if ('privacy.showOnlineStatus' in setOps || 'privacy.showLastSeen' in setOps) {
      refreshPresenceForUser(userId).catch(() => {});
    }
    return updated.privacy;
  },

  async toggleFollow(followerId, targetId) {
    if (String(followerId) === String(targetId)) {
      throw ApiError.badRequest('You cannot follow yourself', null, 'SELF_FOLLOW');
    }

    const targetExists = await User.exists({ _id: targetId, deletedAt: null });
    if (!targetExists) throw ApiError.notFound('Member not found');

    const existing = await Follow.findOneAndDelete({ followerId, followingId: targetId });
    if (existing) {
      await Promise.all([
        User.updateOne({ _id: followerId }, { $inc: { 'stats.followingCount': -1 } }),
        User.updateOne({ _id: targetId }, { $inc: { 'stats.followersCount': -1 } }),
      ]);
      // Any existing direct conversation is kept but hidden/blocked by the
      // mutual-follow gate until they follow each other again.
      import('./storage.service.js')
        .then((m) => m.storageService?.revokeLinkAccessBetweenUsers?.(followerId, targetId))
        .catch(() => {});
      return { following: false, mutual: false };
    }

    await Follow.create({ followerId, followingId: targetId });
    await Promise.all([
      User.updateOne({ _id: followerId }, { $inc: { 'stats.followingCount': 1 } }),
      User.updateOne({ _id: targetId }, { $inc: { 'stats.followersCount': 1 } }),
    ]);

    const targetFollowsActor = await Follow.exists({
      followerId: targetId,
      followingId: followerId,
    });

    if (targetFollowsActor) {
      const conversationId = await celebrateMutualFollow(followerId, targetId);
      return {
        following: true,
        mutual: true,
        ...(conversationId ? { conversationId } : {}),
      };
    }

    // One-way follow: let the target know a follow-back unlocks Messenger.
    try {
      const actor = await User.findById(followerId).select('username').lean();
      await createNotification({
        recipientId: targetId,
        actorId: followerId,
        type: 'follow',
        title: 'নতুন ফলোয়ার / New follower',
        body: 'আপনাকে ফলো করেছেন — follow back করলেই Messenger-এ চ্যাট করতে পারবেন। / started following you — follow back to chat on Messenger.',
        link: actor?.username ? `/members/${actor.username}` : '',
      });
    } catch (err) {
      logger.error('Follow notification failed', err);
    }
    return { following: true, mutual: false };
  },
};
