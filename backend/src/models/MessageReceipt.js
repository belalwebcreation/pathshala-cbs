import mongoose from 'mongoose';

const messageReceiptSchema = new mongoose.Schema(
  {
    messageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message',
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    deliveredAt: { type: Date, default: null },
    readAt: { type: Date, default: null },
  },
  { timestamps: true }
);

messageReceiptSchema.index({ messageId: 1, userId: 1 }, { unique: true });

export const MessageReceipt = mongoose.model('MessageReceipt', messageReceiptSchema);
