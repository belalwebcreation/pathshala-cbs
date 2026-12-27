import mongoose from 'mongoose';

const discussionCategorySchema = new mongoose.Schema(
  {
    slug: {
      type: String,
      required: true,
      unique: true,
      trim: true,
      lowercase: true,
    },
    nameBn: { type: String, required: true, trim: true, maxlength: 80 },
    nameEn: { type: String, required: true, trim: true, maxlength: 80 },
    order: { type: Number, default: 0, index: true },
    isActive: { type: Boolean, default: true, index: true },
    postsCount: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

export const DiscussionCategory = mongoose.model('DiscussionCategory', discussionCategorySchema);
