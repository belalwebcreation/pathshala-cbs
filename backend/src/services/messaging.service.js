import { Conversation } from '../models/Conversation.js';
import { ConversationParticipant } from '../models/ConversationParticipant.js';
import { Message } from '../models/Message.js';
import { MessageDeletion } from '../models/MessageDeletion.js';
import { MessageReaction } from '../models/MessageReaction.js';
import { MessageReceipt } from '../models/MessageReceipt.js';
import { User } from '../models/User.js';
import { UserBlock } from '../models/UserBlock.js';
import { emitToConversation, emitToUser } from '../sockets/index.js';
import { ApiError } from '../utils/ApiError.js';

function buildDirectKey(userA, userB) {
  return [String(userA), String(userB)].sort().join(':');
}

async function assertParticipant(conversationId, userId) {
  const participant = await ConversationParticipant.findOne({
    conversationId,
    userId,
    leftAt: null,
  }).lean();
  if (!participant) {
    throw ApiError.forbidden('You are not an authorized member of this conversation', 'NOT_CONVERSATION_MEMBER');
  }
  return participant;
}

export const messagingService = {
  assertParticipant,

  async listConversations(userId, { page = 1, limit = 20 }) {
    const skip = (page - 1) * limit;
    const memberships = await ConversationParticipant.find({ userId, leftAt: null })
      .sort({ isPinned: -1, updatedAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean();

    const convIds = memberships.map((m) => m.conversationId);
    const conversations = convIds.length
      ? await Conversation.find({ _id: { $in: convIds } }).lean()
      : [];

    const convMap = new Map(conversations.map((c) => [String(c._id), c]));
    const items = memberships
      .map((m) => {
        const conv = convMap.get(String(m.conversationId));
        if (!conv) return null;
        return {
          ...conv,
          membership: {
            role: m.role,
            isPinned: m.isPinned,
            isMuted: m.isMuted,
            isArchived: m.isArchived,
            unreadCount: m.unreadCount,
            lastReadAt: m.lastReadAt,
          },
        };
      })
      .filter(Boolean);

    return { items, page, limit };
  },

  async getOrCreateDirect(userId, recipientId) {
    if (String(userId) === String(recipientId)) {
      throw ApiError.badRequest('Cannot start a direct conversation with yourself');
    }

    const recipient = await User.findOne({ _id: recipientId, deletedAt: null })
      .select('fullName username avatarUrl privacy.allowMessages')
      .lean();
    if (!recipient) throw ApiError.notFound('Recipient not found');

    const blocked = await UserBlock.exists({
      $or: [
        { blockerId: userId, blockedId: recipientId },
        { blockerId: recipientId, blockedId: userId },
      ],
    });
    if (blocked) {
      throw ApiError.forbidden('Messaging is unavailable due to a block setting', 'USER_BLOCKED');
    }

    const directKey = buildDirectKey(userId, recipientId);
    let conversation = await Conversation.findOne({ directKey }).lean();

    if (!conversation) {
      const created = await Conversation.create({
        type: 'private',
        directKey,
        createdBy: userId,
      });
      await ConversationParticipant.insertMany([
        { conversationId: created._id, userId, role: 'member' },
        { conversationId: created._id, userId: recipientId, role: 'member' },
      ]);
      conversation = created.toObject();
    }

    return conversation;
  },

  async getConversationDetail(conversationId, userId) {
    await assertParticipant(conversationId, userId);
    const [conversation, participants] = await Promise.all([
      Conversation.findById(conversationId).lean(),
      ConversationParticipant.find({ conversationId, leftAt: null })
        .populate('userId', 'fullName username avatarUrl lastSeenAt')
        .lean(),
    ]);
    if (!conversation) throw ApiError.notFound('Conversation not found');
    return { conversation, participants };
  },

  async listMessages(conversationId, userId, { page = 1, limit = 30 }) {
    await assertParticipant(conversationId, userId);
    const skip = (page - 1) * limit;

    const deletedRows = await MessageDeletion.find({ userId }).select('messageId').lean();
    const deletedIds = deletedRows.map((d) => d.messageId);

    const filter = {
      conversationId,
      ...(deletedIds.length ? { _id: { $nin: deletedIds } } : {}),
    };

    const [items, total] = await Promise.all([
      Message.find(filter)
        .populate('senderId', 'fullName username avatarUrl')
        .populate('attachmentId', 'fileName mimeType sizeBytes durationSeconds storageFileId')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Message.countDocuments(filter),
    ]);

    return { items: items.reverse(), page, limit, total, hasMore: skip + items.length < total };
  },

  async sendMessage(conversationId, senderId, data) {
    const member = await assertParticipant(conversationId, senderId);
    const conversation = await Conversation.findById(conversationId).lean();
    if (!conversation) throw ApiError.notFound('Conversation not found');

    if (conversation.type === 'group' && conversation.onlyAdminsCanSend && member.role !== 'admin') {
      throw ApiError.forbidden('Only group admins can send messages in this group');
    }

    if (data.type === 'text' && !data.content) {
      throw ApiError.badRequest('Message content cannot be empty');
    }
    if (data.type !== 'text' && !data.attachmentId) {
      throw ApiError.badRequest('Media messages require a verified attachment reference');
    }

    const message = await Message.create({
      conversationId,
      senderId,
      type: data.type,
      content: data.content || '',
      replyToMessageId: data.replyToMessageId || null,
      attachmentId: data.attachmentId || null,
      status: 'sent',
    });

    const preview = (data.content || `[${data.type}]`).slice(0, 140);
    await Promise.all([
      Conversation.updateOne(
        { _id: conversationId },
        {
          $set: {
            lastMessageId: message._id,
            lastMessagePreview: preview,
            lastMessageAt: new Date(),
          },
        }
      ),
      ConversationParticipant.updateMany(
        { conversationId, userId: { $ne: senderId }, leftAt: null },
        { $inc: { unreadCount: 1 } }
      ),
    ]);

    emitToConversation(conversationId, 'message:new', {
      conversationId: String(conversationId),
      message,
    });

    return message;
  },

  async editMessage(messageId, userId, content) {
    const msg = await Message.findById(messageId);
    if (!msg || msg.deletedForAllAt) throw ApiError.notFound('Message not found');
    if (String(msg.senderId) !== String(userId)) {
      throw ApiError.forbidden('Only the sender can edit this message');
    }
    if (msg.type !== 'text') {
      throw ApiError.badRequest('Only text messages can be edited');
    }
    msg.content = content;
    msg.editedAt = new Date();
    await msg.save();
    emitToConversation(msg.conversationId, 'message:updated', { message: msg });
    return msg;
  },

  async deleteMessage(messageId, userId, { forEveryone = false } = {}) {
    const msg = await Message.findById(messageId);
    if (!msg) throw ApiError.notFound('Message not found');
    await assertParticipant(msg.conversationId, userId);

    if (forEveryone) {
      if (String(msg.senderId) !== String(userId)) {
        throw ApiError.forbidden('Only the sender can delete a message for everyone');
      }
      msg.content = '';
      msg.deletedForAllAt = new Date();
      await msg.save();
      emitToConversation(msg.conversationId, 'message:deleted', {
        conversationId: String(msg.conversationId),
        messageId: String(msg._id),
        forEveryone: true,
      });
      return { deleted: true, forEveryone: true };
    }

    await MessageDeletion.updateOne(
      { messageId, userId },
      { $setOnInsert: { messageId, userId } },
      { upsert: true }
    );
    return { deleted: true, forEveryone: false };
  },

  async toggleReaction(messageId, userId, emoji) {
    const msg = await Message.findById(messageId).lean();
    if (!msg) throw ApiError.notFound('Message not found');
    await assertParticipant(msg.conversationId, userId);

    const existing = await MessageReaction.findOne({ messageId, userId });
    if (existing && existing.emoji === emoji) {
      await existing.deleteOne();
      emitToConversation(msg.conversationId, 'message:reaction', {
        messageId: String(messageId),
        userId: String(userId),
        emoji: null,
      });
      return { emoji: null };
    }

    await MessageReaction.findOneAndUpdate(
      { messageId, userId },
      { $set: { emoji } },
      { upsert: true, new: true }
    );
    emitToConversation(msg.conversationId, 'message:reaction', {
      messageId: String(messageId),
      userId: String(userId),
      emoji,
    });
    return { emoji };
  },

  async markRead(messageId, userId) {
    const msg = await Message.findById(messageId).lean();
    if (!msg) throw ApiError.notFound('Message not found');
    await assertParticipant(msg.conversationId, userId);

    const now = new Date();
    await Promise.all([
      MessageReceipt.updateOne(
        { messageId, userId },
        { $set: { readAt: now, deliveredAt: now } },
        { upsert: true }
      ),
      ConversationParticipant.updateOne(
        { conversationId: msg.conversationId, userId },
        { $set: { unreadCount: 0, lastReadAt: now } }
      ),
      String(msg.senderId) !== String(userId)
        ? Message.updateOne({ _id: messageId }, { $set: { status: 'read' } })
        : Promise.resolve(),
    ]);

    emitToConversation(msg.conversationId, 'message:receipt', {
      conversationId: String(msg.conversationId),
      messageId: String(messageId),
      userId: String(userId),
      readAt: now,
    });

    return { readAt: now };
  },

  async updateFlags(conversationId, userId, flags) {
    const update = {};
    for (const key of ['isPinned', 'isMuted', 'isArchived']) {
      if (typeof flags[key] === 'boolean') update[key] = flags[key];
    }
    const updated = await ConversationParticipant.findOneAndUpdate(
      { conversationId, userId, leftAt: null },
      { $set: update },
      { new: true }
    ).lean();
    if (!updated) throw ApiError.notFound('Conversation membership not found');
    return updated;
  },

  async createGroup(creatorId, { name, description = '', memberIds = [] }) {
    const uniqueMemberIds = [...new Set(memberIds.map(String))].filter((id) => id !== String(creatorId));
    const group = await Conversation.create({
      type: 'group',
      name,
      description,
      createdBy: creatorId,
    });

    const docs = [
      { conversationId: group._id, userId: creatorId, role: 'admin' },
      ...uniqueMemberIds.map((id) => ({ conversationId: group._id, userId: id, role: 'member' })),
    ];
    await ConversationParticipant.insertMany(docs);

    for (const memberId of uniqueMemberIds) {
      emitToUser(memberId, 'group:added', { conversationId: String(group._id), name });
    }
    return group;
  },

  async updateGroup(groupId, userId, updates) {
    const member = await assertParticipant(groupId, userId);
    if (member.role !== 'admin') {
      throw ApiError.forbidden('Only group administrators can edit group settings');
    }
    const allowed = ['name', 'description', 'announcement', 'onlyAdminsCanSend', 'inviteEnabled'];
    const setOps = {};
    for (const key of allowed) {
      if (updates[key] !== undefined) setOps[key] = updates[key];
    }
    const updated = await Conversation.findOneAndUpdate(
      { _id: groupId, type: 'group' },
      { $set: setOps },
      { new: true }
    ).lean();
    if (!updated) throw ApiError.notFound('Group not found');
    emitToConversation(groupId, 'group:updated', { group: updated });
    return updated;
  },

  async addGroupMembers(groupId, actorId, memberIds) {
    const actor = await assertParticipant(groupId, actorId);
    if (actor.role !== 'admin') {
      throw ApiError.forbidden('Only group administrators can add members');
    }
    const ops = memberIds.map((uid) => ({
      updateOne: {
        filter: { conversationId: groupId, userId: uid },
        update: { $set: { leftAt: null }, $setOnInsert: { role: 'member' } },
        upsert: true,
      },
    }));
    await ConversationParticipant.bulkWrite(ops);
    emitToConversation(groupId, 'group:members_added', { groupId: String(groupId), memberIds });
    return { added: memberIds.length };
  },

  async removeGroupMember(groupId, actorId, targetUserId) {
    const actor = await assertParticipant(groupId, actorId);
    const isSelfLeave = String(actorId) === String(targetUserId);
    if (!isSelfLeave && actor.role !== 'admin') {
      throw ApiError.forbidden('Only group administrators can remove other members');
    }
    await ConversationParticipant.updateOne(
      { conversationId: groupId, userId: targetUserId },
      { $set: { leftAt: new Date() } }
    );
    emitToConversation(groupId, 'group:member_removed', {
      groupId: String(groupId),
      userId: String(targetUserId),
    });
    return { removed: true };
  },
};
