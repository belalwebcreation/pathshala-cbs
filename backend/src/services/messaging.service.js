import { Conversation } from '../models/Conversation.js';
import { ConversationParticipant } from '../models/ConversationParticipant.js';
import { Follow } from '../models/Follow.js';
import { Message } from '../models/Message.js';
import { MessageDeletion } from '../models/MessageDeletion.js';
import { MessageReaction } from '../models/MessageReaction.js';
import { MessageReceipt } from '../models/MessageReceipt.js';
import { User } from '../models/User.js';
import { UserBlock } from '../models/UserBlock.js';
import { emitToConversation, emitToUser, isUserOnline } from '../sockets/index.js';
import { ApiError } from '../utils/ApiError.js';

function buildDirectKey(userA, userB) {
  return [String(userA), String(userB)].sort().join(':');
}

/**
 * Direct (1:1) messaging rule: two members may chat privately only when
 * the follow is mutual — A follows B AND B follows A. Group conversations
 * are unaffected. Existing private conversations are never deleted when a
 * follow is removed; they are hidden from the inbox and sending is blocked
 * until the follow becomes mutual again.
 */
/** Attach persisted reactions to lean messages (refresh-proof hydration). */
export function attachMessageReactions(items, reactionRows) {
  const byMessage = new Map();
  for (const r of reactionRows || []) {
    const key = String(r.messageId);
    if (!byMessage.has(key)) byMessage.set(key, []);
    byMessage.get(key).push({ emoji: r.emoji, by: String(r.userId) });
  }
  return items.map((m) => ({ ...m, reactions: byMessage.get(String(m._id)) || [] }));
}

export const FOLLOW_BACK_SYSTEM_MESSAGE =
  '🎉 নতুন ফলোয়ার যুক্ত হয়েছেন! এখন আপনারা Messenger-এ চ্যাট করতে পারবেন।';

export function followBackRequiredError() {
  return ApiError.forbidden(
    'Direct messaging requires a mutual follow. You can message each other once you follow each other.',
    'FOLLOW_BACK_REQUIRED'
  );
}

export async function isMutualFollow(userA, userB) {
  if (!userA || !userB || String(userA) === String(userB)) return false;
  const [aFollowsB, bFollowsA] = await Promise.all([
    Follow.exists({ followerId: userA, followingId: userB }),
    Follow.exists({ followerId: userB, followingId: userA }),
  ]);
  return Boolean(aFollowsB && bFollowsA);
}

/** Subset of `otherIds` that mutually follow `userId` (one query). */
async function mutualOtherIds(userId, otherIds) {
  const ids = [...new Set(otherIds.map(String))].filter((id) => id !== String(userId));
  if (!ids.length) return new Set();
  const rows = await Follow.find({
    $or: [
      { followerId: userId, followingId: { $in: ids } },
      { followerId: { $in: ids }, followingId: userId },
    ],
  })
    .select('followerId followingId')
    .lean();
  const iFollow = new Set();
  const followsMe = new Set();
  for (const row of rows) {
    if (String(row.followerId) === String(userId)) iFollow.add(String(row.followingId));
    else followsMe.add(String(row.followerId));
  }
  return new Set(ids.filter((id) => iFollow.has(id) && followsMe.has(id)));
}

/**
 * Get or create the 1:1 conversation WITHOUT the mutual-follow gate.
 * Internal only: callers must have already established eligibility
 * (getOrCreateDirect checks mutual follow; toggleFollow calls this at the
 * moment a follow-back makes the pair mutual).
 */
async function ensureDirectConversation(userId, recipientId) {
  const directKey = buildDirectKey(userId, recipientId);
  let conversation = await Conversation.findOne({ directKey }).lean();

  if (!conversation) {
    try {
      const created = await Conversation.create({
        type: 'private',
        directKey,
        createdBy: userId,
      });
      conversation = created.toObject();
    } catch (err) {
      // Concurrent create lost the unique-directKey race: reuse the winner.
      if (err?.code !== 11000) throw err;
      conversation = await Conversation.findOne({ directKey }).lean();
      if (!conversation) throw err;
    }
  }

  // Idempotent membership (also revives a participant who had left).
  await ConversationParticipant.bulkWrite(
    [userId, recipientId].map((uid) => ({
      updateOne: {
        filter: { conversationId: conversation._id, userId: uid },
        update: { $set: { leftAt: null }, $setOnInsert: { role: 'member' } },
        upsert: true,
      },
    }))
  );

  return conversation;
}

/** Server-generated system message (e.g. follow-back welcome). */
async function postSystemMessage(conversationId, senderId, content) {
  const message = await Message.create({
    conversationId,
    senderId,
    type: 'system',
    content,
    status: 'sent',
  });
  const participants = await ConversationParticipant.find({
    conversationId,
    leftAt: null,
  })
    .select('userId')
    .lean();
  await Promise.all([
    Conversation.updateOne(
      { _id: conversationId },
      {
        $set: {
          lastMessageId: message._id,
          lastMessagePreview: content.slice(0, 140),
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
  for (const participant of participants) {
    emitToUser(participant.userId, 'conversation:updated', {
      conversationId: String(conversationId),
      type: 'private',
    });
  }
  return message;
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
  /** Members who mutually follow the viewer — the only people a new
   *  private chat can be started with (new-chat picker). */
  async listMutualMembers(userId) {
    const [iFollow, followsMe] = await Promise.all([
      Follow.find({ followerId: userId }).select('followingId').lean(),
      Follow.find({ followingId: userId }).select('followerId').lean(),
    ]);
    const followerIds = new Set(followsMe.map((f) => String(f.followerId)));
    const mutualIds = iFollow.map((f) => String(f.followingId)).filter((id) => followerIds.has(id));
    if (!mutualIds.length) return { items: [] };
    const users = await User.find({ _id: { $in: mutualIds }, status: { $ne: 'banned' } })
      .select('fullName username avatarUrl lastSeenAt')
      .sort({ fullName: 1 })
      .lean();
    return {
      items: users.map((u) => ({
        id: String(u._id),
        fullName: u.fullName,
        username: u.username,
        avatarUrl: u.avatarUrl || '',
        online: isUserOnline(u._id),
        lastSeenAt: u.lastSeenAt || null,
      })),
    };
  },
  isMutualFollow,
  ensureDirectConversation,
  postSystemMessage,

  async listConversations(userId, { page = 1, limit = 20 }) {
    const skip = (page - 1) * limit;
    // Fetch all memberships first: non-mutual private chats are hidden
    // (data kept), so paging must happen after that filter.
    const memberships = await ConversationParticipant.find({ userId, leftAt: null })
      .sort({ isPinned: -1, updatedAt: -1 })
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

    const privateOtherIds = items
      .filter((c) => c.type === 'private' && c.directKey)
      .map((c) => c.directKey.split(':').find((id) => id !== String(userId)))
      .filter(Boolean);
    const mutualIds = await mutualOtherIds(userId, privateOtherIds);
    const visible = items.filter((c) => {
      if (c.type !== 'private') return true;
      const otherId = c.directKey?.split(':').find((id) => id !== String(userId));
      // Legacy private rows without a directKey stay visible; gated sends
      // still protect them.
      return !otherId || mutualIds.has(otherId);
    });

    const pageItems = visible.slice(skip, skip + limit);
    // Attach participants in ONE query (names + live presence) so the
    // client never fires a detail request per private chat (N+1 = slow inbox).
    const pageIds = pageItems.map((c) => c._id);
    const participantRows = pageIds.length
      ? await ConversationParticipant.find({ conversationId: { $in: pageIds }, leftAt: null })
          .populate('userId', 'fullName username avatarUrl lastSeenAt')
          .lean()
      : [];
    const byConv = new Map();
    for (const row of participantRows) {
      const key = String(row.conversationId);
      if (!byConv.has(key)) byConv.set(key, []);
      byConv.get(key).push({
        ...row,
        online: isUserOnline(row.userId?._id || row.userId),
      });
    }
    return {
      items: pageItems.map((c) => ({ ...c, participants: byConv.get(String(c._id)) || [] })),
      page,
      limit,
    };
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

    if (!(await isMutualFollow(userId, recipientId))) {
      throw followBackRequiredError();
    }

    return ensureDirectConversation(userId, recipientId);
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
    return {
      conversation,
      participants: participants.map((row) => ({
        ...row,
        online: isUserOnline(row.userId?._id || row.userId),
      })),
    };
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
        .populate('attachmentId', 'fileName mimeType sizeBytes durationSeconds storageFileId fileDeletedAt')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Message.countDocuments(filter),
    ]);

    const reactionRows = items.length
      ? await MessageReaction.find({ messageId: { $in: items.map((m) => m._id) } })
          .select('messageId userId emoji').lean()
      : [];
    return {
      items: attachMessageReactions(items.reverse(), reactionRows),
      page, limit, total, hasMore: skip + items.length < total,
    };
  },

  async sendMessage(conversationId, senderId, data) {
    const member = await assertParticipant(conversationId, senderId);
    const conversation = await Conversation.findById(conversationId).lean();
    if (!conversation) throw ApiError.notFound('Conversation not found');

    if (conversation.type === 'group' && conversation.onlyAdminsCanSend && member.role !== 'admin') {
      throw ApiError.forbidden('Only group admins can send messages in this group');
    }

    if (data.type === 'system') {
      throw ApiError.badRequest('System messages cannot be sent by members');
    }

    if (conversation.type === 'private') {
      const otherId =
        conversation.directKey?.split(':').find((id) => id !== String(senderId)) ||
        (
          await ConversationParticipant.findOne({
            conversationId,
            userId: { $ne: senderId },
            leftAt: null,
          })
            .select('userId')
            .lean()
        )?.userId;
      if (otherId && !(await isMutualFollow(senderId, otherId))) {
        throw followBackRequiredError();
      }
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
