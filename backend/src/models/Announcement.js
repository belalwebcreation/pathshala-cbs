import mongoose from 'mongoose';

export const ANNOUNCEMENT_STATUSES = ['draft', 'scheduled', 'published', 'archived'];

const announcementSchema = new mongoose.Schema(
  {
    titleBn: { type: String, required: true, trim: true, maxlength: 160 },
    titleEn: { type: String, trim: true, maxlength: 160, default: '' },
    bodyBn: { type: String, required: true, trim: true, maxlength: 5000 },
    bodyEn: { type: String, trim: true, maxlength: 5000, default: '' },
    status: { type: String, enum: ANNOUNCEMENT_STATUSES, default: 'draft', index: true },
    isPinned: { type: Boolean, default: false, index: true },
    scheduledAt: { type: Date, default: null, index: true },
    publishedAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

announcementSchema.index({ status: 1, isPinned: -1, publishedAt: -1 });

export const Announcement = mongoose.model('Announcement', announcementSchema);
