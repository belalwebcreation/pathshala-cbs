import { Conversation } from '../models/Conversation.js';
import { ConversationParticipant } from '../models/ConversationParticipant.js';
import { Follow } from '../models/Follow.js';
import { Message } from '../models/Message.js';
import { MessageAttachment } from '../models/MessageAttachment.js';
import { MessageDeletion } from '../models/MessageDeletion.js';
import { MessageReaction } from '../models/MessageReaction.js';
import { MessageReceipt } from '../models/MessageReceipt.js';
import { User } from '../models/User.js';
import { UserBlock } from '../models/UserBlock.js';
import { emitToConversation, emitToUser, evictUserFromConversation, isUserOnline } from '../sockets/index.js';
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

/** Block + allowMessages gate for every private-chat action. */
export async function assertPrivateChatAllowed(userA, userB) {
  if (!userA || !userB || String(userA) === String(userB)) return;
  const blocked = await UserBlock.exists({
    $or: [
      { blockerId: userA, blockedId: userB },
      { blockerId: userB, blockedId: userA },
    ],
  });
  if (blocked) {
    throw ApiError.forbidden('Messaging is unavailable due to a block setting', 'USER_BLOCKED');
  }
  const other = await User.findById(userB).select('privacy.allowMessages status deletedAt').lean();
  if (!other || other.deletedAt || other.status === 'banned') {
    throw ApiError.notFound('Recipient not found');
  }
  if (other.privacy?.allowMessages === false) {
    throw ApiError.forbidden('This member is not accepting messages', 'MESSAGES_NOT_ALLOWED');
  }
}

async function otherPrivateId(conversation, userId) {
  return (
    conversation.directKey?.split(':').find((id) => id !== String(userId)) ||
    (await ConversationParticipant.findOne({
      conversationId: conversation._id, userId: { $ne: userId }, leftAt: null,
    }).select('userId').lean())?.userId
  );
}

const MESSAGE_POPULATE = [
  { path: 'senderId', select: 'fullName username avatarUrl' },
  { path: 'attachmentId', select: 'fileName mimeType sizeBytes durationSeconds storageFileId fileDeletedAt' },
  {
    path: 'replyToMessageId',
    select: 'content type senderId deletedForAllAt createdAt',
    populate: { path: 'senderId', select: 'fullName username avatarUrl' },
  },
];

async function populatedMessage(messageId) {
  return Message.findById(messageId).populate(MESSAGE_POPULATE).lean();
}

async function emitConversationUpdated(conversationId, extra = {}) {
  const participants = await ConversationParticipant.find({ conversationId, leftAt: null })
    .select('userId').lean();
  for (const p of participants) {
    emitToUser(p.userId, 'conversation:updated', {
      conversationId: String(conversationId), ...extra,
    });
  }
  return participants;
}

/** Strip presence a user chose to hide (showOnlineStatus/showLastSeen). */
function applyPresencePrivacy(row) {
  const user = row.userId && typeof row.userId === 'object' ? row.userId : null;
  const privacy = user?.privacy || {};
  const online = privacy.showOnlineStatus === false ? false : isUserOnline(user?._id || row.userId);
  const out = { ...row, online };
  if (user) {
    out.userId = { ...user };
    if (privacy.showLastSeen === false) out.userId.lastSeenAt = null;
    delete out.userId.privacy;
  }
  return out;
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
      .select('fullName username avatarUrl lastSeenAt privacy.showOnlineStatus privacy.showLastSeen')
      .sort({ fullName: 1 })
      .lean();
    return {
      items: users.map((u) => ({
        id: String(u._id),
        fullName: u.fullName,
        username: u.username,
        avatarUrl: u.avatarUrl || '',
        online: u.privacy?.showOnlineStatus === false ? false : isUserOnline(u._id),
        lastSeenAt: u.privacy?.showLastSeen === false ? null : u.lastSeenAt || null,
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

    visible.sort((a, b) => {
      const pin = (b.membership.isPinned ? 1 : 0) - (a.membership.isPinned ? 1 : 0);
      if (pin) return pin;
      return new Date(b.lastMessageAt || b.updatedAt || 0) - new Date(a.lastMessageAt || a.updatedAt || 0);
    });
    const pageItems = visible.slice(skip, skip + limit);
    // Attach participants in ONE query (names + live presence) so the
    // client never fires a detail request per private chat (N+1 = slow inbox).
    const pageIds = pageItems.map((c) => c._id);
    const participantRows = pageIds.length
      ? await ConversationParticipant.find({ conversationId: { $in: pageIds }, leftAt: null })
          .populate('userId', 'fullName username avatarUrl lastSeenAt privacy.showOnlineStatus privacy.showLastSeen')
          .lean()
      : [];
    const byConv = new Map();
    for (const row of participantRows) {
      const key = String(row.conversationId);
      if (!byConv.has(key)) byConv.set(key, []);
      byConv.get(key).push(applyPresencePrivacy(row));
    }
    return {
      items: pageItems.map((c) => ({ ...c, participants: byConv.get(String(c._id)) || [] })),
      page,
      limit,
      total: visible.length,
      hasMore: skip + pageItems.length < visible.length,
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

    await assertPrivateChatAllowed(userId, recipientId);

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
        .populate('userId', 'fullName username avatarUrl lastSeenAt privacy.showOnlineStatus privacy.showLastSeen')
        .lean(),
    ]);
    if (!conversation) throw ApiError.notFound('Conversation not found');
    return { conversation, participants: participants.map(applyPresencePrivacy) };
  },

  async listMessages(conversationId, userId, { page = 1, limit = 30, before = null } = {}) {
    await assertParticipant(conversationId, userId);
    const skip = before ? 0 : (page - 1) * limit;

    const deletedRows = await MessageDeletion.find({
      userId,
      $or: [{ conversationId }, { conversationId: null }],
    }).select('messageId').lean();
    const deletedIds = deletedRows.map((d) => d.messageId);

    const beforeDate = before ? new Date(before) : null;
    const filter = {
      conversationId,
      ...(deletedIds.length ? { _id: { $nin: deletedIds } } : {}),
      ...(beforeDate && !Number.isNaN(beforeDate.getTime())
        ? { createdAt: { $lt: beforeDate } }
        : {}),
    };

    const [items, total] = await Promise.all([
      Message.find(filter)
        .populate(MESSAGE_POPULATE)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Message.countDocuments({ conversationId }),
    ]);

    const reactionRows = items.length
      ? await MessageReaction.find({ messageId: { $in: items.map((m) => m._id) } })
          .select('messageId userId emoji').lean()
      : [];
    const ordered = attachMessageReactions(items.reverse(), reactionRows);
    return {
      items: ordered,
      page, limit, total,
      hasMore: items.length === limit,
      nextCursor: ordered.length ? ordered[0].createdAt : null,
    };
  },

  /** Dedicated shared media/files/voice list for the info drawer. */
  async listConversationAttachments(conversationId, userId, { kind = 'media', limit = 60 } = {}) {
    await assertParticipant(conversationId, userId);
    const types = kind === 'files' ? ['document']
      : kind === 'voice' ? ['voice', 'audio'] : ['image', 'video'];
    const items = await Message.find({
      conversationId, type: { $in: types }, attachmentId: { $ne: null }, deletedForAllAt: null,
    })
      .populate(MESSAGE_POPULATE)
      .sort({ createdAt: -1 })
      .limit(Math.min(100, Math.max(1, limit)))
      .lean();
    return { items: items.reverse(), kind };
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

    let recipientIds = [];
    if (conversation.type === 'private') {
      const otherId = await otherPrivateId(conversation, senderId);
      if (otherId) {
        await assertPrivateChatAllowed(senderId, otherId);
        if (!(await isMutualFollow(senderId, otherId))) throw followBackRequiredError();
        recipientIds = [otherId];
      }
    } else {
      const rows = await ConversationParticipant.find({
        conversationId, userId: { $ne: senderId }, leftAt: null,
      }).select('userId').lean();
      recipientIds = rows.map((r) => r.userId);
    }

    if (data.type === 'text' && !data.content) {
      throw ApiError.badRequest('Message content cannot be empty');
    }
    if (data.type !== 'text' && !data.attachmentId) {
      throw ApiError.badRequest('Media messages require a verified attachment reference');
    }

    // IDOR guards: attachment must be the sender's own, in THIS
    // conversation; reply target must belong to THIS conversation.
    if (data.attachmentId) {
      const owned = await MessageAttachment.exists({
        _id: data.attachmentId, conversationId, ownerId: senderId,
      });
      if (!owned) throw ApiError.forbidden('Attachment does not belong to this conversation', 'ATTACHMENT_NOT_OWNED');
    }
    if (data.replyToMessageId) {
      const target = await Message.exists({ _id: data.replyToMessageId, conversationId });
      if (!target) throw ApiError.badRequest('Reply target is not in this conversation', null, 'REPLY_TARGET_INVALID');
    }

    const anyRecipientOnline = recipientIds.some((id) => isUserOnline(id));
    const message = await Message.create({
      conversationId,
      senderId,
      type: data.type,
      content: data.content || '',
      replyToMessageId: data.replyToMessageId || null,
      attachmentId: data.attachmentId || null,
      status: anyRecipientOnline ? 'delivered' : 'sent',
    });
    if (anyRecipientOnline) {
      await MessageReceipt.bulkWrite(
        recipientIds.filter((id) => isUserOnline(id)).map((uid) => ({
          updateOne: {
            filter: { messageId: message._id, userId: uid },
            update: { $setOnInsert: { deliveredAt: new Date() } },
            upsert: true,
          },
        }))
      ).catch(() => {});
    }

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

    const populated = await populatedMessage(message._id);
    emitToConversation(conversationId, 'message:new', {
      conversationId: String(conversationId),
      message: populated,
    });
    // Badge/preview for participants who do not have this chat open.
    await emitConversationUpdated(conversationId, {
      lastMessagePreview: preview,
      lastMessageAt: populated.createdAt,
      senderId: String(senderId),
    });

    return populated;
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
    const conversation = await Conversation.findById(msg.conversationId).lean();
    if (conversation?.type === 'private') {
      const otherId = await otherPrivateId(conversation, userId);
      if (otherId) await assertPrivateChatAllowed(userId, otherId);
    }
    msg.content = content;
    msg.editedAt = new Date();
    await msg.save();
    if (conversation && String(conversation.lastMessageId) === String(msg._id)) {
      await Conversation.updateOne(
        { _id: msg.conversationId },
        { $set: { lastMessagePreview: content.slice(0, 140) } }
      );
    }
    const populated = await populatedMessage(msg._id);
    emitToConversation(msg.conversationId, 'message:updated', { message: populated });
    await emitConversationUpdated(msg.conversationId, { lastMessagePreview: content.slice(0, 140) });
    return populated;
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
      const conversation = await Conversation.findById(msg.conversationId).select('lastMessageId').lean();
      if (conversation && String(conversation.lastMessageId) === String(msg._id)) {
        await Conversation.updateOne(
          { _id: msg.conversationId },
          { $set: { lastMessagePreview: 'This message was deleted' } }
        );
        await emitConversationUpdated(msg.conversationId, { lastMessagePreview: 'This message was deleted' });
      }
      emitToConversation(msg.conversationId, 'message:deleted', {
        conversationId: String(msg.conversationId),
        messageId: String(msg._id),
        forEveryone: true,
      });
      return { deleted: true, forEveryone: true };
    }

    await MessageDeletion.updateOne(
      { messageId, userId },
      { $setOnInsert: { messageId, userId, conversationId: msg.conversationId } },
      { upsert: true }
    );
    return { deleted: true, forEveryone: false };
  },

  async toggleReaction(messageId, userId, emoji) {
    const msg = await Message.findById(messageId).lean();
    if (!msg) throw ApiError.notFound('Message not found');
    await assertParticipant(msg.conversationId, userId);
    const conversation = await Conversation.findById(msg.conversationId).lean();
    if (conversation?.type === 'private') {
      const otherId = await otherPrivateId(conversation, userId);
      if (otherId) await assertPrivateChatAllowed(userId, otherId);
    }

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
    const me = await User.findById(userId).select('privacy.readReceipts').lean();
    const receiptsVisible = me?.privacy?.readReceipts !== false;

    // Everything up to this message (from others) becomes read; anything
    // newer keeps counting as unread instead of being wiped to zero.
    const unreadUpTo = await Message.find({
      conversationId: msg.conversationId,
      senderId: { $ne: userId },
      createdAt: { $lte: msg.createdAt },
      deletedForAllAt: null,
    }).select('_id senderId').lean();
    if (receiptsVisible && unreadUpTo.length) {
      await MessageReceipt.bulkWrite(unreadUpTo.map((m) => ({
        updateOne: {
          filter: { messageId: m._id, userId },
          update: { $set: { readAt: now }, $setOnInsert: { deliveredAt: now } },
          upsert: true,
        },
      }))).catch(() => {});
    }
    const remainingUnread = await Message.countDocuments({
      conversationId: msg.conversationId,
      senderId: { $ne: userId },
      createdAt: { $gt: msg.createdAt },
      deletedForAllAt: null,
    });
    await ConversationParticipant.updateOne(
      { conversationId: msg.conversationId, userId },
      { $set: { unreadCount: remainingUnread, lastReadAt: now } }
    );

    if (receiptsVisible && unreadUpTo.length) {
      // Private: read. Group: read only once every other member read it.
      const others = await ConversationParticipant.find({
        conversationId: msg.conversationId, leftAt: null,
      }).select('userId').lean();
      for (const m of unreadUpTo) {
        const needed = others.map((o) => String(o.userId)).filter((id) => id !== String(m.senderId));
        const readCount = await MessageReceipt.countDocuments({
          messageId: m._id, userId: { $in: needed }, readAt: { $ne: null },
        });
        if (needed.length && readCount >= needed.length) {
          await Message.updateOne({ _id: m._id }, { $set: { status: 'read' } });
        } else if (needed.length > 1) {
          await Message.updateOne(
            { _id: m._id, status: 'sent' }, { $set: { status: 'delivered' } }
          );
        }
      }
      emitToConversation(msg.conversationId, 'message:receipt', {
        conversationId: String(msg.conversationId),
        messageId: String(messageId),
        messageIds: unreadUpTo.map((m) => String(m._id)),
        userId: String(userId),
        readAt: now,
      });
    }
    return { readAt: now, unreadCount: remainingUnread };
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
    if (uniqueMemberIds.length) {
      const valid = await User.find({
        _id: { $in: uniqueMemberIds }, deletedAt: null, status: { $ne: 'banned' },
      }).select('_id').lean();
      if (valid.length !== uniqueMemberIds.length) {
        throw ApiError.badRequest('One or more members are not available', null, 'INVALID_GROUP_MEMBER');
      }
    }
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
    const uniqueIds = [...new Set(memberIds.map(String))];
    const valid = await User.find({
      _id: { $in: uniqueIds }, deletedAt: null, status: { $ne: 'banned' },
    }).select('_id').lean();
    if (valid.length !== uniqueIds.length) {
      throw ApiError.badRequest('One or more members are not available', null, 'INVALID_GROUP_MEMBER');
    }
    const ops = uniqueIds.map((uid) => ({
      updateOne: {
        filter: { conversationId: groupId, userId: uid },
        update: { $set: { leftAt: null }, $setOnInsert: { role: 'member' } },
        upsert: true,
      },
    }));
    await ConversationParticipant.bulkWrite(ops);
    const group = await Conversation.findById(groupId).select('name').lean();
    for (const uid of uniqueIds) {
      emitToUser(uid, 'group:added', { conversationId: String(groupId), name: group?.name || '' });
    }
    emitToConversation(groupId, 'group:members_added', { groupId: String(groupId), memberIds: uniqueIds });
    return { added: uniqueIds.length };
  },

  async removeGroupMember(groupId, actorId, targetUserId) {
    const actor = await assertParticipant(groupId, actorId);
    const isSelfLeave = String(actorId) === String(targetUserId);
    if (!isSelfLeave && actor.role !== 'admin') {
      throw ApiError.forbidden('Only group administrators can remove other members');
    }
    const target = await ConversationParticipant.findOne({
      conversationId: groupId, userId: targetUserId, leftAt: null,
    }).lean();
    if (!target) throw ApiError.notFound('Member not found in this group');
    if (target.role === 'admin') {
      const [adminCount, memberCount] = await Promise.all([
        ConversationParticipant.countDocuments({ conversationId: groupId, role: 'admin', leftAt: null }),
        ConversationParticipant.countDocuments({ conversationId: groupId, leftAt: null }),
      ]);
      if (adminCount <= 1 && memberCount > 1) {
        throw ApiError.badRequest(
          'The last admin cannot leave while members remain. Make another member admin first.',
          null, 'LAST_ADMIN'
        );
      }
    }
    await ConversationParticipant.updateOne(
      { conversationId: groupId, userId: targetUserId },
      { $set: { leftAt: new Date() } }
    );
    evictUserFromConversation(targetUserId, groupId);
    emitToUser(targetUserId, 'group:member_removed', {
      groupId: String(groupId), userId: String(targetUserId),
    });
    emitToConversation(groupId, 'group:member_removed', {
      groupId: String(groupId),
      userId: String(targetUserId),
    });
    return { removed: true };
  },
};
