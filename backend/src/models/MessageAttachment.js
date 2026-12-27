import mongoose from 'mongoose';

/**
 * Stores messaging media metadata ONLY — never raw binaries or permanent public Drive URLs.
 * Actual storage file references live in `StorageFile` (Phase 10).
 */
const messageAttachmentSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
      index: true,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    storageFileId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'StorageFile',
      required: true,
      index: true,
    },
    fileName: { type: String, required: true, maxlength: 200 },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true, min: 1 },
    durationSeconds: { type: Number, default: null },
    // Set when owner auto-cleans / clean-now deletes the Drive file
    fileDeletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const MessageAttachment = mongoose.model('MessageAttachment', messageAttachmentSchema);
