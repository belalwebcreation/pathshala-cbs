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
    emailDigest: { type: Boolean, default: false },
  },
  { timestamps: true }
);

export const NotificationPreference = mongoose.model(
  'NotificationPreference',
  notificationPreferenceSchema
);
