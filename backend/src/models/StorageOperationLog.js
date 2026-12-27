import mongoose from 'mongoose';

const storageOperationLogSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    provider: {
      type: String,
      enum: ['google_drive', 'cloudinary', 's3', 'r2'],
      required: true,
    },
    operation: {
      type: String,
      enum: ['connect', 'disconnect', 'upload', 'share', 'access', 'revoke', 'delete', 'quota_check'],
      required: true,
    },
    outcome: {
      type: String,
      enum: ['success', 'failed', 'quota_exceeded', 'permission_denied', 'revoked'],
      required: true,
      index: true,
    },
    errorCode: { type: String, default: '' },
    sizeBytes: { type: Number, default: 0 },
  },
  { timestamps: true }
);

export const StorageOperationLog = mongoose.model(
  'StorageOperationLog',
  storageOperationLogSchema
);
