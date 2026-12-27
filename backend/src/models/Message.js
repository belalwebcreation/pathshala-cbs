import mongoose from 'mongoose';

// 'system' messages are server-generated only (e.g. follow-back welcome);
// the send-message validator excludes it so users cannot forge one.
export const MESSAGE_TYPES = ['text', 'image', 'video', 'audio', 'voice', 'document', 'system'];

const messageSchema = new mongoose.Schema(
  {
    conversationId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Conversation',
      required: true,
      index: true,
    },
    senderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    type: {
      type: String,
      enum: MESSAGE_TYPES,
      default: 'text',
    },
    content: {
      type: String,
      trim: true,
      maxlength: 4000,
      default: '',
    },
    replyToMessageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message',
      default: null,
    },
    forwardedFromId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message',
      default: null,
    },
    attachmentId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'MessageAttachment',
      default: null,
    },
    status: {
      type: String,
      enum: ['sent', 'delivered', 'read', 'failed'],
      default: 'sent',
    },
    editedAt: { type: Date, default: null },
    deletedForAllAt: { type: Date, default: null },
  },
  { timestamps: true }
);

messageSchema.index({ conversationId: 1, createdAt: -1 });

export const Message = mongoose.model('Message', messageSchema);
