import { z } from 'zod';
import { MESSAGE_TYPES } from '../models/Message.js';
import { objectIdSchema } from './social.validator.js';

export const createDirectConversationSchema = z.object({
  recipientId: objectIdSchema,
});

export const createGroupSchema = z.object({
  name: z.string().trim().min(2).max(100),
  description: z.string().trim().max(500).optional().default(''),
  memberIds: z.array(objectIdSchema).max(249).default([]), // + creator = 250 cap
});

export const updateGroupSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  description: z.string().trim().max(500).optional(),
  announcement: z.string().trim().max(500).optional(),
  onlyAdminsCanSend: z.boolean().optional(),
  inviteEnabled: z.boolean().optional(),
});

export const addGroupMembersSchema = z.object({
  memberIds: z.array(objectIdSchema).min(1).max(250),
});

export const groupMemberRoleSchema = z.object({
  role: z.enum(['admin', 'member']),
});

// Canonical field is conversationId; targetConversationId accepted as alias.
export const forwardMessageSchema = z
  .object({
    conversationId: objectIdSchema.optional(),
    targetConversationId: objectIdSchema.optional(),
  })
  .refine((v) => Boolean(v.conversationId || v.targetConversationId), {
    message: 'conversationId is required',
  })
  .transform((v) => ({ conversationId: v.conversationId || v.targetConversationId }));

export const sendMessageSchema = z.object({
  type: z.enum(MESSAGE_TYPES.filter((t) => t !== 'system')).default('text'),
  content: z.string().trim().max(4000).default(''),
  replyToMessageId: objectIdSchema.optional(),
  attachmentId: objectIdSchema.optional(),
});

export const editMessageSchema = z.object({
  content: z.string().trim().min(1).max(4000),
});

export const messageReactionSchema = z.object({
  emoji: z.string().trim().min(1).max(16),
});

export const conversationFlagsSchema = z.object({
  isPinned: z.boolean().optional(),
  isMuted: z.boolean().optional(),
  isArchived: z.boolean().optional(),
});

export const notificationPrefsSchema = z.object({
  inAppReactions: z.boolean().optional(),
  inAppComments: z.boolean().optional(),
  inAppMessages: z.boolean().optional(),
  inAppAnnouncements: z.boolean().optional(),
  inAppFollows: z.boolean().optional(),
  inAppMentions: z.boolean().optional(),
  inAppReplies: z.boolean().optional(),
  inAppGroups: z.boolean().optional(),
  inAppMembership: z.boolean().optional(),
  inAppModeration: z.boolean().optional(),
  emailDigest: z.boolean().optional(),
});

export const groupPhotoSchema = z.object({
  avatarUrl: z
    .string()
    .url()
    .max(600)
    .refine((u) => u.startsWith('https://'), 'Image URL must use https')
    .or(z.literal(''))
    .optional(),
});
