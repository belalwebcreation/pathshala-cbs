import mongoose from 'mongoose';

const storagePermissionSchema = new mongoose.Schema(
  {
    storageFileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'StorageFile',
      required: true,
      index: true,
    },
    grantedToUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    providerPermissionId: { type: String, default: '' },
    role: { type: String, enum: ['reader'], default: 'reader' },
    status: {
      type: String,
      enum: ['granted', 'pending', 'failed', 'revoked'],
      default: 'pending',
    },
    lastError: { type: String, maxlength: 300, default: '' },
  },
  { timestamps: true }
);

storagePermissionSchema.index({ storageFileId: 1, grantedToUserId: 1 }, { unique: true });

export const StoragePermission = mongoose.model('StoragePermission', storagePermissionSchema);
