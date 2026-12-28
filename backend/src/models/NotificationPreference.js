import mongoose from 'mongoose';

const notificationPreferenceSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    inAppReactions: { type: Boolean, default: true },
    inAppComments: { type: Boolean, default: true },
    inAppMessages: { type: Boolean, default: true },
    inAppAnnouncements: { type: Boolean, default: true },
    inAppFollows: { type: Boolean, default: true },
    // Mentions/replies fall back to inAppComments when unset on legacy docs.
    inAppMentions: { type: Boolean, default: true },
    inAppReplies: { type: Boolean, default: true },
    inAppGroups: { type: Boolean, default: true },
    inAppMembership: { type: Boolean, default: true },
    inAppModeration: { type: Boolean, default: true },
    emailDigest: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const NotificationPreference = mongoose.model(
  'NotificationPreference',
  notificationPreferenceSchema
);
