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

  revokeById(id) {
    return UserSession.updateOne(
      { _id: id },
      { $set: { isRevoked: true, revokedAt: new Date() } }
    );
  },

  revokeFamily(tokenFamily) {
    return UserSession.updateMany(
      { tokenFamily, isRevoked: false },
      { $set: { isRevoked: true, revokedAt: new Date() } }
    );
  },

  revokeAllForUser(userId) {
    return UserSession.updateMany(
      { userId, isRevoked: false },
      { $set: { isRevoked: true, revokedAt: new Date() } }
    );
  },
};
