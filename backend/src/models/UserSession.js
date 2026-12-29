import mongoose from 'mongoose';

const userSessionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    refreshTokenHash: {
      type: String,
      required: true,
      unique: true,
      select: false,
    },
    tokenFamily: {
      type: String,
      required: true,
      index: true,
    },
    userAgent: {
      type: String,
      default: '',
      maxlength: 256,
    },
    ipAddress: {
      type: String,
      default: '',
      maxlength: 64,
    },
    isRevoked: {
      type: Boolean,
      default: false,
      index: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    // Why the session ended. 'rotated' (replaced by a refresh) is what
    // enables the short concurrent-refresh grace window; a logout or
    // reuse revocation must never be grace-replayed.
    revokeReason: {
      type: String,
      enum: ['rotated', 'logout', 'logout_all', 'reuse', 'inactive', 'password_reset', 'password_change', 'account_deleted', null],
      default: null,
    },
    expiresAt: {
      type: Date,
      required: true,
      index: { expires: 0 }, // MongoDB TTL index removes expired sessions automatically
    },
  },
  { timestamps: true }
);

export const UserSession = mongoose.model('UserSession', userSessionSchema);
