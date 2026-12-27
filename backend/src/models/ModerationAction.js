import mongoose from 'mongoose';

export const MODERATION_ACTIONS = [
  'member_approved', 'member_suspended', 'member_restored', 'member_banned', 'member_role_changed',
  'post_removed', 'post_restored', 'post_pinned', 'post_unpinned',
  'comment_removed', 'comment_restored',
  'report_resolved', 'report_dismissed',
];

const moderationActionSchema = new mongoose.Schema(
  {
    actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    action: { type: String, enum: MODERATION_ACTIONS, required: true, index: true },
    targetType: { type: String, enum: ['user', 'post', 'comment', 'report'], required: true, index: true },
    targetId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    reason: { type: String, trim: true, maxlength: 1000, default: '' },
    metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
  },
  { timestamps: true }
);

moderationActionSchema.index({ createdAt: -1 });

export const ModerationAction = mongoose.model('ModerationAction', moderationActionSchema);
