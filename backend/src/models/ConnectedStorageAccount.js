import mongoose from 'mongoose';

const connectedStorageAccountSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    provider: {
      type: String,
      enum: ['google_drive'],
      required: true,
      default: 'google_drive',
    },
    status: {
      type: String,
      enum: ['connected', 'expired', 'revoked', 'disconnected', 'quota_exceeded'],
      default: 'connected',
      index: true,
    },
    scope: {
      type: String,
      required: true,
      default: 'https://www.googleapis.com/auth/drive.file',
    },
    accountEmailHint: {
      type: String,
      default: '',
      select: false,
    },
    // AES-256-GCM encrypted credentials — never returned in default queries or API responses
    encryptedAccessToken: {
      type: String,
      default: '',
      select: false,
    },
    encryptedRefreshToken: {
      type: String,
      default: '',
      select: false,
    },
    tokenExpiresAt: { type: Date, default: null },
    quotaUsedBytes: { type: Number, default: null },
    quotaLimitBytes: { type: Number, default: null },
    lastCheckedAt: { type: Date, default: null },
    disconnectedAt: { type: Date, default: null },
    // Messenger file auto-clean: delete own Drive files older than 1/7 days
    autoCleanMode: { type: String, enum: ['off', 'daily', 'weekly'], default: 'off', index: true },
    lastAutoCleanAt: { type: Date, default: null },
  },
  { timestamps: true }
);

connectedStorageAccountSchema.index({ userId: 1, provider: 1 }, { unique: true });

export const ConnectedStorageAccount = mongoose.model(
  'ConnectedStorageAccount',
  connectedStorageAccountSchema
);
