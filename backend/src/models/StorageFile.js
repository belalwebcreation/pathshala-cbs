import mongoose from 'mongoose';

const storageFileSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      index: true,
      default: null,
    },
    provider: {
      type: String,
      enum: ['google_drive', 'cloudinary', 's3', 'r2'],
      required: true,
      index: true,
    },
    providerFileId: {
      type: String,
      required: true,
      index: true,
    },
    originalName: { type: String, required: true, maxlength: 200 },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true, min: 1 },
    // Files are strictly private by default — never expose permanent public URLs
    isPublic: { type: Boolean, default: false },
    referenceCount: { type: Number, default: 1, min: 0 },
    status: {
      type: String,
      enum: ['active', 'missing', 'revoked', 'deleted'],
      default: 'active',
      index: true,
    },
    deletedAt: { type: Date, default: null },
    // Set only when the anyone-with-link fallback was granted for this file
    linkAccessGrantedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const StorageFile = mongoose.model('StorageFile', storageFileSchema);
