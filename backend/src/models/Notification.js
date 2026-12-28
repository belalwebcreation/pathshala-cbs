import mongoose from 'mongoose';

export const NOTIFICATION_TYPES = [
  'reaction',
  'comment',
  'reply',
  'mention',
  'follow',
  'follow_back',
  'message',
  'group_invite',
  'group_update',
  'announcement',
  'membership_approved',
  'moderation',
];

const notificationSchema = new mongoose.Schema(
  {
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    actorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    type: {
      type: String,
      enum: NOTIFICATION_TYPES,
      required: true,
    },
    title: { type: String, trim: true, maxlength: 160, default: '' },
    body: { type: String, trim: true, maxlength: 300, default: '' },
    link: { type: String, trim: true, maxlength: 240, default: '' },
    isRead: { type: Boolean, default: false, index: true },
    readAt: { type: Date, default: null },
  },
  { timestamps: true }
);

notificationSchema.index({ recipientId: 1, isRead: 1, createdAt: -1 });
// Reaction-notification dedupe lookup (recipient + actor + type + link, recent)
notificationSchema.index({ recipientId: 1, actorId: 1, type: 1, link: 1, createdAt: -1 });

export const Notification = mongoose.model('Notification', notificationSchema);
