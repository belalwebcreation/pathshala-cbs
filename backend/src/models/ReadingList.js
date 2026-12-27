import mongoose from 'mongoose';

export const SHELF_KEYS = ['reading', 'want', 'completed', 'favorite'];

const readingListSchema = new mongoose.Schema(
  {
    ownerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    shelf: {
      type: String,
      enum: SHELF_KEYS,
      required: true,
    },
    isPublic: { type: Boolean, default: true },
  },
  { timestamps: true }
);

readingListSchema.index({ ownerId: 1, shelf: 1 }, { unique: true });

export const ReadingList = mongoose.model('ReadingList', readingListSchema);
