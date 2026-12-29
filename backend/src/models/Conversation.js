import mongoose from 'mongoose';

const conversationSchema = new mongoose.Schema(
  {
    type: {
      type: String,
      enum: ['private', 'group'],
      required: true,
      index: true,
    },
    // Deterministic sorted key for 1:1 chats (`userA:userB`) preventing duplicates
    directKey: {
      type: String,
      unique: true,
      sparse: true,
    },
    name: { type: String, trim: true, maxlength: 100, default: '' },
    description: { type: String, trim: true, maxlength: 500, default: '' },
    avatarUrl: { type: String, default: '' },
    // Cloudinary id of the group photo; server-side cleanup only.
    avatarPublicId: { type: String, default: '', select: false },
    announcement: { type: String, trim: true, maxlength: 500, default: '' },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    inviteEnabled: { type: Boolean, default: true },
    onlyAdminsCanSend: { type: Boolean, default: false },
    lastMessageId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Message',
      default: null,
    },
    lastMessagePreview: { type: String, maxlength: 140, default: '' },
    lastMessageAt: { type: Date, default: Date.now, index: true },
  },
  { timestamps: true }
);

export const Conversation = mongoose.model('Conversation', conversationSchema);
