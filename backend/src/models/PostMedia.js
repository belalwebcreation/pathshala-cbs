import mongoose from 'mongoose';

const postMediaSchema = new mongoose.Schema(
  {
    postId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Post',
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

export const PostMedia = mongoose.model('PostMedia', postMediaSchema);
