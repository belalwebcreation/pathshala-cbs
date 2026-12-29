import mongoose from 'mongoose';

export const REPORT_TARGET_TYPES = ['post', 'comment', 'user', 'community_group'];
export const REPORT_REASONS = ['spam', 'harassment', 'hate_speech', 'misinformation', 'inappropriate', 'copyright', 'other'];
export const REPORT_STATUSES = ['open', 'reviewing', 'resolved', 'dismissed'];

const reportSchema = new mongoose.Schema(
  {
    reporterId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    targetType: { type: String, enum: REPORT_TARGET_TYPES, required: true, index: true },
    targetId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    reason: { type: String, enum: REPORT_REASONS, required: true, index: true },
    details: { type: String, trim: true, maxlength: 1000, default: '' },
    status: { type: String, enum: REPORT_STATUSES, default: 'open', index: true },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    resolutionNote: { type: String, trim: true, maxlength: 1000, default: '' },
  },
  { timestamps: true }
);

reportSchema.index({ status: 1, createdAt: -1 });
reportSchema.index({ reporterId: 1, targetType: 1, targetId: 1, status: 1 });

export const Report = mongoose.model('Report', reportSchema);
