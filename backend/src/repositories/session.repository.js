import { UserSession } from '../models/UserSession.js';

export const sessionRepository = {
  create(data) {
    return UserSession.create(data);
  },

  findActiveByTokenHash(refreshTokenHash) {
    return UserSession.findOne({
      refreshTokenHash,
      isRevoked: false,
      expiresAt: { $gt: new Date() },
    })
      .select('+refreshTokenHash')
      .lean();
  },

  findAnyByTokenHash(refreshTokenHash) {
    return UserSession.findOne({ refreshTokenHash })
      .select('+refreshTokenHash')
      .lean();
  },

  /**
   * Atomically claim an active session for refresh rotation: exactly one
   * concurrent caller wins the findOneAndUpdate; the loser sees null and
   * falls into the grace-window path instead of triggering reuse
   * detection against its own other tab.
   */
  claimActiveByTokenHash(refreshTokenHash) {
    return UserSession.findOneAndUpdate(
      {
        refreshTokenHash,
        isRevoked: false,
        expiresAt: { $gt: new Date() },
      },
      { $set: { isRevoked: true, revokedAt: new Date(), revokeReason: 'rotated' } },
      { new: true }
    )
      .select('+refreshTokenHash')
      .lean();
  },

  findActiveByFamily(tokenFamily) {
    return UserSession.findOne({
      tokenFamily,
      isRevoked: false,
      expiresAt: { $gt: new Date() },
    })
      .select('+refreshTokenHash')
      .lean();
  },

  listActiveForUser(userId, limit = 20) {
    return UserSession.find({
      userId,
      isRevoked: false,
      expiresAt: { $gt: new Date() },
    })
      .select('+refreshTokenHash')
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
  },

  revokeById(id, reason = 'logout') {
    return UserSession.updateOne(
      { _id: id },
      { $set: { isRevoked: true, revokedAt: new Date(), revokeReason: reason } }
    );
  },

  revokeFamily(tokenFamily, reason = 'reuse') {
    return UserSession.updateMany(
      { tokenFamily, isRevoked: false },
      { $set: { isRevoked: true, revokedAt: new Date(), revokeReason: reason } }
    );
  },

  revokeAllForUser(userId, reason = 'logout_all') {
    return UserSession.updateMany(
      { userId, isRevoked: false },
      { $set: { isRevoked: true, revokedAt: new Date(), revokeReason: reason } }
    );
  },
};
