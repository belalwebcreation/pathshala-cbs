import mongoose from 'mongoose';

const postMediaSchema = new mongoose.Schema(
  {
    postId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Post',
      default: null, // null = uploaded but not yet attached to a post
      index: true,
    },
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    provider: {
      type: String,
      enum: ['cloudinary', 'google_drive', 's3', 'r2'],
      required: true,
    },
    providerFileId: { type: String, required: true },
    url: { type: String, default: '' },
    mimeType: { type: String, required: true },
    sizeBytes: { type: Number, required: true, min: 1 },
    alt: { type: String, trim: true, maxlength: 200, default: '' },
    width: { type: Number },
    height: { type: Number },
    isPublic: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// Orphan sweep (postId: null, older than 24h) + ownership lookups
postMediaSchema.index({ postId: 1, createdAt: 1 });
postMediaSchema.index({ ownerId: 1, postId: 1 });
postMediaSchema.index({ providerFileId: 1 });

export const PostMedia = mongoose.model('PostMedia', postMediaSchema);
