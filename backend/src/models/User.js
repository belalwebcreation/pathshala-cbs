import mongoose from 'mongoose';
import {
  ALL_MEMBER_STATUSES,
  ALL_ROLES,
  MEMBER_STATUS,
  ROLES,
} from '../constants/index.js';

const userSchema = new mongoose.Schema(
  {
    fullName: {
      type: String,
      required: true,
      trim: true,
      minlength: 2,
      maxlength: 80,
    },
    username: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      minlength: 3,
      maxlength: 30,
      match: /^[a-z0-9._-]+$/,
      index: true,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      select: false, // Never expose private email publicly by default
      index: true,
    },
    emailVerified: {
      type: Boolean,
      default: false,
    },
    // False only for placeholder emails (Facebook login without email
    // permission, e.g. fb_<id>@facebook.pathshala.local). Any future
    // verification/notification mail must skip hasRealEmail === false.
    hasRealEmail: {
      type: Boolean,
      default: true,
    },
    authProvider: {
      type: String,
      enum: ['google', 'facebook', 'local'],
      required: true,
      default: 'google',
    },
    googleId: {
      type: String,
      unique: true,
      sparse: true,
      select: false,
    },
    facebookId: {
      type: String,
      unique: true,
      sparse: true,
      select: false,
    },
    passwordHash: {
      type: String,
      select: false, // Never include in default queries
    },
    // Password reset: only the SHA-256 hash of the emailed token is
    // stored (raw token exists only in the email link), with a short
    // expiry; cleared on use / password change / account deletion.
    passwordResetTokenHash: { type: String, default: '', select: false },
    passwordResetExpiresAt: { type: Date, default: null, select: false },
    avatarUrl: { type: String, default: '' },
    coverUrl: { type: String, default: '' },
    // Cloudinary publicIds for profile images uploaded through
    // POST /users/profile/media (feed/profile images live on Cloudinary,
    // never proxied through Render; Messenger files stay on Drive).
    // select:false so they never leak in public/profile payloads; the
    // media service selects them explicitly (+avatarPublicId) to clean
    // up the previous image on replace/remove.
    avatarPublicId: { type: String, default: '', select: false },
    coverPublicId: { type: String, default: '', select: false },
    // Username change bookkeeping: cooldown is enforced from
    // usernameChangedAt (null = never changed, first change is free)
    // and previous usernames stay reserved via usernameHistory so an
    // old profile link cannot be claimed by someone else.
    usernameChangedAt: { type: Date, default: null },
    usernameHistory: {
      type: [
        {
          _id: false,
          username: { type: String, trim: true, lowercase: true },
          changedAt: { type: Date, default: Date.now },
        },
      ],
      default: [],
      select: false,
    },
    bio: { type: String, trim: true, maxlength: 240, default: '' },
    location: { type: String, trim: true, maxlength: 80, default: '' },
    dateOfBirth: { type: Date, select: false },
    interests: { type: [String], default: [], index: true },
    favoriteGenres: { type: [String], default: [], index: true },
    role: {
      type: String,
      enum: ALL_ROLES,
      default: ROLES.MEMBER,
      index: true,
    },
    status: {
      type: String,
      enum: ALL_MEMBER_STATUSES,
      default: MEMBER_STATUS.ACTIVE,
      index: true,
    },
    onboardingCompleted: {
      type: Boolean,
      default: false,
    },
    acceptedGuidelinesAt: {
      type: Date,
    },
    privacy: {
      showLocation: { type: Boolean, default: true },
      showReadingLists: { type: Boolean, default: true },
      allowMessages: { type: Boolean, default: true },
      showOnlineStatus: { type: Boolean, default: true },
      showLastSeen: { type: Boolean, default: true },
      readReceipts: { type: Boolean, default: true },
    },
    stats: {
      postsCount: { type: Number, default: 0, min: 0 },
      commentsCount: { type: Number, default: 0, min: 0 },
      followersCount: { type: Number, default: 0, min: 0 },
      followingCount: { type: Number, default: 0, min: 0 },
      reactionsReceived: { type: Number, default: 0, min: 0 },
    },
    lastSeenAt: { type: Date, default: Date.now },
    deletedAt: { type: Date, default: null },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.passwordHash;
        delete ret.passwordResetTokenHash;
        delete ret.passwordResetExpiresAt;
        delete ret.googleId;
        delete ret.facebookId;
        delete ret.avatarPublicId;
        delete ret.coverPublicId;
        delete ret.usernameHistory;
        delete ret.__v;
        return ret;
      },
    },
  }
);

userSchema.index({ fullName: 'text', username: 'text', bio: 'text' });
// Reserved previous usernames (check-username / rename collision check).
userSchema.index({ 'usernameHistory.username': 1 });
// Reset-token lookup by hash (sparse: most users have none).
userSchema.index({ passwordResetTokenHash: 1 }, { sparse: true });

export const User = mongoose.model('User', userSchema);
