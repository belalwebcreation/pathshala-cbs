import mongoose from 'mongoose';

export const COMMUNITY_GROUP_PRIVACIES = ['public', 'private'];

const communityGroupSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 3, maxlength: 80 },
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
      maxlength: 90,
      index: true,
    },
    description: { type: String, trim: true, maxlength: 2000, default: '' },
    coverUrl: { type: String, trim: true, maxlength: 600, default: '' },
    // Cloudinary id of the cover; never exposed to clients (select
    // explicitly with +coverPublicId only for server-side cleanup).
    coverPublicId: { type: String, trim: true, maxlength: 300, default: '', select: false },
    privacy: {
      type: String,
      enum: COMMUNITY_GROUP_PRIVACIES,
      default: 'public',
      index: true,
    },
    rules: { type: String, trim: true, maxlength: 5000, default: '' },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    memberCount: { type: Number, default: 1, min: 0 },
    postApproval: { type: Boolean, default: false },
    deletedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true }
);

// Discover list: live public groups, newest first.
communityGroupSchema.index({ privacy: 1, deletedAt: 1, createdAt: -1, _id: -1 });
communityGroupSchema.index({ name: 'text', description: 'text' });

export const CommunityGroup = mongoose.model('CommunityGroup', communityGroupSchema);
