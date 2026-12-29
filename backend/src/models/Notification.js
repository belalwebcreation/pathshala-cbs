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
  'community_group_join_request',
  'community_group_approved',
  'community_group_invite',
  'community_group_post',
];

const notificationSchema = new mongoose.Schema(
  {
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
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
    // Internal path only (enforced in notification.service sanitizeInternalLink).
    link: { type: String, trim: true, maxlength: 240, default: '' },
    isRead: { type: Boolean, default: false },
    readAt: { type: Date, default: null },
    // Grouping: unread notifications sharing recipient+groupKey aggregate
    // into one row (e.g. "5 people reacted to your post").
    groupKey: { type: String, trim: true, maxlength: 240, default: '' },
    // Distinct actors in the group (capped in the service) + denormalized
    // count/latest slice for cheap rendering without populating everyone.
    actorIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    latestActorIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }],
    actorCount: { type: Number, default: 1, min: 0 },
    eventCount: { type: Number, default: 1, min: 0 },
    // Idempotency / dedupe key (unique when present). Windowed dedupes
    // embed a time bucket so the key frees up after the window.
    dedupeKey: { type: String, trim: true, maxlength: 300, default: null },
    // Sort key for the list: bumped when a grouped notification receives a
    // new event, untouched by read/unread toggles (unlike updatedAt).
    lastEventAt: { type: Date, default: Date.now },
    // Retention: TTL index deletes the row once this passes. Set on create
    // (180d), shortened on read (30d after readAt), extended on unread.
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// Cursor list (recipient + lastEventAt/_id keyset), unread filter/count.
notificationSchema.index({ recipientId: 1, lastEventAt: -1, _id: -1 });
notificationSchema.index({ recipientId: 1, isRead: 1, lastEventAt: -1, _id: -1 });
// Group aggregation lookup (unread group for a recipient).
notificationSchema.index({ recipientId: 1, groupKey: 1, isRead: 1, lastEventAt: -1 });
// Same-actor dedupe lookup (recipient + actor + type + link, recent).
notificationSchema.index({ recipientId: 1, actorId: 1, type: 1, link: 1, createdAt: -1 });
// Idempotency: one row per dedupe key, ever (bucketed keys expire by name).
notificationSchema.index(
  { dedupeKey: 1 },
  { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } }
);
// TTL retention. Null/missing expiresAt rows are ignored by Mongo TTL;
// the cleanup job sweeps those legacy rows by age instead.
notificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Notification = mongoose.model('Notification', notificationSchema);
