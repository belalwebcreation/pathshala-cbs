import mongoose from 'mongoose';
import { Follow } from '../models/Follow.js';
import { User } from '../models/User.js';
import { ApiError } from '../utils/ApiError.js';

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const userService = {
  async listMembers({ q = '', interest = '', genre = '', sort = 'recent', page = 1, limit = 12 }) {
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

    const safeItems = items.map((u) => {
      if (!u.privacy?.showLocation) delete u.location;
      delete u.privacy;
      return u;
    });

    return { items: safeItems, page, limit, total, hasMore: skip + items.length < total };
  },

  async getPublicProfile(idOrUsername) {
    const isId = mongoose.isValidObjectId(idOrUsername);
    const query = isId
      ? { _id: idOrUsername, deletedAt: null }
      : { username: String(idOrUsername).toLowerCase(), deletedAt: null };

    const user = await User.findOne(query)
      .select('fullName username avatarUrl coverUrl bio location interests favoriteGenres role status stats privacy createdAt')
      .lean();

    if (!user) throw ApiError.notFound('Member not found', 'MEMBER_NOT_FOUND');

    if (!user.privacy?.showLocation) delete user.location;
    return user;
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
      return { following: false };
    }

    await Follow.create({ followerId, followingId: targetId });
    await Promise.all([
      User.updateOne({ _id: followerId }, { $inc: { 'stats.followingCount': 1 } }),
      User.updateOne({ _id: targetId }, { $inc: { 'stats.followersCount': 1 } }),
    ]);
    return { following: true };
  },
};
