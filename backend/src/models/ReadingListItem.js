import mongoose from 'mongoose';
import { SHELF_KEYS } from './ReadingList.js';

const readingListItemSchema = new mongoose.Schema(
  {
    listId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'ReadingList',
      required: true,
      index: true,
    },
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
      index: true,
    },
    title: { type: String, required: true, trim: true, maxlength: 160 },
    author: { type: String, required: true, trim: true, maxlength: 120 },
    genre: { type: String, default: 'novel', trim: true, lowercase: true },
  },
  { timestamps: true }
);

readingListItemSchema.index({ ownerId: 1, createdAt: -1, _id: -1 });

export const ReadingListItem = mongoose.model('ReadingListItem', readingListItemSchema);
