import mongoose from 'mongoose';

const conversationParticipantSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: ['admin', 'member'],
      default: 'member',
    },
    isPinned: { type: Boolean, default: false },
    isMuted: { type: Boolean, default: false },
    isArchived: { type: Boolean, default: false },
    unreadCount: { type: Number, default: 0, min: 0 },
    lastReadAt: { type: Date, default: null },
    // createdAt of the newest message read (monotonic watermark used to
    // filter newly-unread messages in markRead; null on legacy rows).
    lastReadMessageAt: { type: Date, default: null },
    leftAt: { type: Date, default: null, index: true },
  },
  { timestamps: true }
);

conversationParticipantSchema.index({ conversationId: 1, userId: 1 }, { unique: true });

export const ConversationParticipant = mongoose.model(
  'ConversationParticipant',
  conversationParticipantSchema
);
