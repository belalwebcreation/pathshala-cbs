import mongoose from 'mongoose';
import { Conversation } from '../models/Conversation.js';
import { ConversationParticipant } from '../models/ConversationParticipant.js';
import { Follow } from '../models/Follow.js';
import { Message } from '../models/Message.js';
import { MessageAttachment } from '../models/MessageAttachment.js';
import { MessageDeletion } from '../models/MessageDeletion.js';
import { MessageReaction } from '../models/MessageReaction.js';
import { MessageReceipt } from '../models/MessageReceipt.js';
import { StorageFile } from '../models/StorageFile.js';
import { User } from '../models/User.js';
import { UserBlock } from '../models/UserBlock.js';
import { emitToConversation, emitToUser, evictUserFromConversation, isUserOnline } from '../sockets/index.js';
import { cloudinaryProvider } from '../integrations/storage/CloudinaryStorageProvider.js';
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
export const MAX_MESSENGER_GROUP_MEMBERS = 250;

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

/** limit+1 pagination: fetch one extra row to know hasMore exactly. */
export function pageWithHasMore(rows, limit) {
  const hasMore = rows.length > limit;
  return { items: hasMore ? rows.slice(0, limit) : rows, hasMore };
}

export function escapeSearchRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Read watermark = createdAt of the newest message the member has read.
 * It never moves backwards (marking an older message read must not make
 * newer, already-read messages unread again).
 */
export function nextReadWatermark(previousWatermark, messageCreatedAt) {
  const prev = previousWatermark ? new Date(previousWatermark).getTime() : null;
  const next = new Date(messageCreatedAt).getTime();
  return new Date(prev != null && prev > next ? prev : next);
}

/**
 * Classify messages for bulk status promotion after a markRead.
 * Private: read once the other member read it. Group: read only once every
 * other current member read it; partially-read group messages are delivered.
 * `readersByMessageId`: Map<messageId, Set<userId>> of read-receipt holders.
 */
export function classifyReadStatuses(messages, participantIds, readersByMessageId) {
  const fullyReadIds = [];
  const deliveredIds = [];
  const everyone = participantIds.map(String);
  for (const m of messages) {
    const needed = everyone.filter((id) => id !== String(m.senderId));
    if (!needed.length) continue;
    const readers = readersByMessageId.get(String(m._id)) || new Set();
    if (needed.every((id) => readers.has(id))) fullyReadIds.push(m._id);
    else if (needed.length > 1) deliveredIds.push(m._id);
  }
  return { fullyReadIds, deliveredIds };
}

/**
 * Delete-for-everyone media cleanup hook.
 * Calls `storageService.revokeLinkAccessForFile({ storageFileId,
 * attachmentId, messageId, conversationId, requesterId })` when present
 * (guarded dynamic import — storage.service.js imports this module).
 * The helper revokes link access only when no live reference remains.
 * Either way the attachment is marked fileDeletedAt so every client
 * renders the "file deleted" placeholder instead of the media.
 */
export async function cleanupDeletedMessageMedia(msg, userId, deps = {}) {
  if (!msg?.attachmentId) return { mediaCleanup: 'none' };
  const attachment = deps.attachment
    ?? (await MessageAttachment.findById(msg.attachmentId).lean().catch(() => null));
  let storageService = deps.storageService;
  if (storageService === undefined) {
    // Dynamic import: storage.service.js imports this module (cycle).
    storageService = await import('./storage.service.js')
      .then((m) => m.storageService)
      .catch(() => null);
  }
  const markDeleted = deps.markAttachmentDeleted
    ?? ((attachmentId) => MessageAttachment.updateOne(
      { _id: attachmentId },
      { $set: { fileDeletedAt: new Date() } }
    ));
  if (typeof storageService?.revokeLinkAccessForFile === 'function' && attachment?.storageFileId) {
    const result = await storageService.revokeLinkAccessForFile({
      storageFileId: attachment.storageFileId,
      attachmentId: msg.attachmentId,
      messageId: msg._id,
      conversationId: msg.conversationId,
      requesterId: userId,
    }).catch(() => null);
    await Promise.resolve(markDeleted(msg.attachmentId)).catch(() => {});
    return result?.revoked
      ? { mediaCleanup: 'revoked' }
      : { mediaCleanup: 'marked', ...(result?.reason ? { revokeReason: result.reason } : {}) };
  }
  await Promise.resolve(markDeleted(msg.attachmentId)).catch(() => {});
  return { mediaCleanup: 'marked' };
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
async function postSystemMessage(conversationId, senderId, content, conversationType = 'private') {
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
      type: conversationType,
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

/**
 * Viewer fields for a conversation payload so clients can disable
 * the composer without scanning participants: viewerRole/myRole is
 * the viewer's participant role ('admin' | 'member'), canSend is
 * false exactly when a group has onlyAdminsCanSend and the viewer
 * is not a group admin (the same gate sendMessage enforces).
 */
/** avatarPublicId is select:false, but aggregations ($lookup) and
 * document toObject() bypass that — strip it from every payload. */
export function stripConversationPublicId(conversation) {
  if (!conversation || typeof conversation !== 'object') return conversation;
  const { avatarPublicId: _avatarPublicId, ...safe } = conversation;
  return safe;
}

export function conversationViewerFields(conversation, viewerRole) {
  const role = viewerRole || null;
  return {
    viewerRole: role,
    myRole: role,
    canSend: !(
      conversation?.type === 'group' &&
      conversation?.onlyAdminsCanSend &&
      role !== 'admin'
    ),
  };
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

/**
 * Group-add gate: nobody may pull a member into a group across a
 * block (either direction, against the actor, existing members, or
 * fellow invitees) or against that member's allowMessages setting.
 * Without this, a blocked person could add their victim to a group
 * and message them there. On top of this, createGroup/addGroupMembers
 * require a mutual follow between the actor and each added member
 * (assertMutualFollowForGroup) — Messenger groups are friends-only,
 * unlike the open community groups.
 */
export async function assertGroupMembersAllowed(actorId, memberIds, existingMemberIds = []) {
  const invitees = [...new Set(memberIds.map(String))].filter((id) => id !== String(actorId));
  if (!invitees.length) return;
  const users = await User.find({ _id: { $in: invitees }, deletedAt: null })
    .select('_id status privacy.allowMessages')
    .lean();
  const byId = new Map(users.map((u) => [String(u._id), u]));
  for (const id of invitees) {
    const user = byId.get(id);
    if (!user || user.status === 'banned' || user.status === 'suspended') {
      throw ApiError.badRequest('One or more members are not available', null, 'INVALID_GROUP_MEMBER');
    }
    if (user.privacy?.allowMessages === false) {
      throw ApiError.forbidden('This member is not accepting messages', 'MESSAGES_NOT_ALLOWED');
    }
  }
  const others = [...new Set([String(actorId), ...existingMemberIds.map(String), ...invitees])];
  const blocked = await UserBlock.exists({
    $or: [
      { blockerId: { $in: invitees }, blockedId: { $in: others } },
      { blockerId: { $in: others }, blockedId: { $in: invitees } },
    ],
  });
  if (blocked) {
    throw ApiError.forbidden('Messaging is unavailable due to a block setting', 'USER_BLOCKED');
  }
}

/**
 * Messenger-group gate: the actor may only add members who mutually
 * follow them (same rule as starting a private chat). Throws 403
 * GROUP_MUTUAL_FOLLOW_REQUIRED listing the non-mutual member ids.
 */
export async function assertMutualFollowForGroup(actorId, memberIds) {
  const invitees = [...new Set(memberIds.map(String))].filter(
    (id) => id !== String(actorId)
  );
  if (!invitees.length) return;
  const mutual = await mutualOtherIds(actorId, invitees);
  const nonMutual = invitees.filter((id) => !mutual.has(id));
  if (nonMutual.length) {
    throw new ApiError(
      403,
      'You can only add members who mutually follow you to a Messenger group.',
      { code: 'GROUP_MUTUAL_FOLLOW_REQUIRED', details: { memberIds: nonMutual } }
    );
  }
}

/** Display names for system messages, keyed by user id. */
async function displayNames(userIds) {
  const ids = [...new Set(userIds.map(String))];
  if (!ids.length) return new Map();
  const users = await User.find({ _id: { $in: ids } })
    .select('fullName username')
    .lean()
    .catch(() => []);
  return new Map(
    users.map((u) => [String(u._id), u.fullName || (u.username ? `@${u.username}` : 'A member')])
  );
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
  {
    path: 'forwardedFromId',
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

/**
 * Recipients for a new message, enforcing private-chat gates
 * (block / allowMessages / mutual follow). Shared by send + forward.
 */
async function resolveRecipientIds(conversation, senderId) {
  if (conversation.type === 'private') {
    const otherId = await otherPrivateId(conversation, senderId);
    if (!otherId) return [];
    await assertPrivateChatAllowed(senderId, otherId);
    if (!(await isMutualFollow(senderId, otherId))) throw followBackRequiredError();
    return [otherId];
  }
  const rows = await ConversationParticipant.find({
    conversationId: conversation._id, userId: { $ne: senderId }, leftAt: null,
  }).select('userId').lean();
  return rows.map((r) => r.userId);
}

/** Create + fan out a message (receipts, unread, preview, socket emits). */
async function publishMessage({ conversationId, senderId, recipientIds, fields }) {
  const anyRecipientOnline = recipientIds.some((id) => isUserOnline(id));
  const message = await Message.create({
    conversationId,
    senderId,
    status: anyRecipientOnline ? 'delivered' : 'sent',
    ...fields,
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
  const preview = (fields.content || `[${fields.type}]`).slice(0, 140);
  await Promise.all([
    Conversation.updateOne(
      { _id: conversationId },
      { $set: { lastMessageId: message._id, lastMessagePreview: preview, lastMessageAt: new Date() } }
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
  await emitConversationUpdated(conversationId, {
    lastMessagePreview: preview,
    lastMessageAt: populated.createdAt,
    senderId: String(senderId),
  });
  return populated;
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
    // Mutual-follow ids first (ids only), then ONE aggregation does
    // the visibility filter, sort and pagination in the database —
    // previously every membership+conversation was loaded into memory
    // and sliced in JS, which slows down as the inbox grows.
    const [iFollow, followsMe] = await Promise.all([
      Follow.find({ followerId: userId }).select('followingId').lean(),
      Follow.find({ followingId: userId }).select('followerId').lean(),
    ]);
    const followerIds = new Set(followsMe.map((f) => String(f.followerId)));
    const visibleDirectKeys = iFollow
      .map((f) => String(f.followingId))
      .filter((id) => followerIds.has(id))
      .map((id) => buildDirectKey(userId, id));

    const [result] = await ConversationParticipant.aggregate([
      { $match: { userId: new mongoose.Types.ObjectId(String(userId)), leftAt: null } },
      {
        $lookup: {
          from: 'conversations',
          localField: 'conversationId',
          foreignField: '_id',
          as: 'conv',
        },
      },
      { $unwind: '$conv' },
      {
        $match: {
          $or: [
            { 'conv.type': { $ne: 'private' } },
            // Legacy private rows without a directKey stay visible;
            // gated sends still protect them.
            { 'conv.directKey': { $exists: false } },
            { 'conv.directKey': null },
            { 'conv.directKey': { $in: visibleDirectKeys } },
          ],
        },
      },
      { $sort: { isPinned: -1, 'conv.lastMessageAt': -1, 'conv.updatedAt': -1 } },
      {
        $facet: {
          items: [{ $skip: skip }, { $limit: limit }],
          total: [{ $count: 'count' }],
        },
      },
    ]);
    const total = result?.total?.[0]?.count || 0;
    const pageItems = (result?.items || []).map((row) => ({
      ...stripConversationPublicId(row.conv),
      ...conversationViewerFields(row.conv, row.role),
      membership: {
        role: row.role,
        isPinned: row.isPinned,
        isMuted: row.isMuted,
        isArchived: row.isArchived,
        unreadCount: row.unreadCount,
        lastReadAt: row.lastReadAt,
      },
    }));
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
      total,
      hasMore: skip + pageItems.length < total,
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

    const conversation = await ensureDirectConversation(userId, recipientId);
    return { ...stripConversationPublicId(conversation), ...conversationViewerFields(conversation, 'member') };
  },

  async getConversationDetail(conversationId, userId) {
    const viewerParticipant = await assertParticipant(conversationId, userId);
    const [conversation, participants] = await Promise.all([
      Conversation.findById(conversationId).lean(),
      ConversationParticipant.find({ conversationId, leftAt: null })
        .populate('userId', 'fullName username avatarUrl lastSeenAt privacy.showOnlineStatus privacy.showLastSeen')
        .lean(),
    ]);
    if (!conversation) throw ApiError.notFound('Conversation not found');
    const viewerFields = conversationViewerFields(conversation, viewerParticipant.role);
    return {
      conversation: { ...stripConversationPublicId(conversation), ...viewerFields },
      participants: participants.map(applyPresencePrivacy),
      ...viewerFields,
    };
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

    // limit+1: one extra row tells us hasMore exactly (a full page no
    // longer falsely claims another page exists).
    const [rows, total] = await Promise.all([
      Message.find(filter)
        .populate(MESSAGE_POPULATE)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit + 1)
        .lean(),
      Message.countDocuments({ conversationId }),
    ]);
    const { items, hasMore } = pageWithHasMore(rows, limit);

    const reactionRows = items.length
      ? await MessageReaction.find({ messageId: { $in: items.map((m) => m._id) } })
          .select('messageId userId emoji').lean()
      : [];
    const ordered = attachMessageReactions(items.reverse(), reactionRows);
    return {
      items: ordered,
      page, limit, total,
      hasMore,
      nextCursor: ordered.length ? ordered[0].createdAt : null,
    };
  },

  /**
   * In-chat search: substring match (case-insensitive, regex-escaped) over
   * message content/captions in ONE conversation. Newest first; page
   * backwards with `before` = nextCursor from the previous response.
   */
  async searchMessages(conversationId, userId, { q = '', limit = 30, before = null } = {}) {
    await assertParticipant(conversationId, userId);
    const query = String(q || '').trim();
    if (!query) {
      throw ApiError.badRequest('Search query is required', null, 'SEARCH_QUERY_REQUIRED');
    }
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 30));
    const deletedRows = await MessageDeletion.find({
      userId,
      $or: [{ conversationId }, { conversationId: null }],
    }).select('messageId').lean();
    const deletedIds = deletedRows.map((d) => d.messageId);
    const beforeDate = before ? new Date(before) : null;
    const rows = await Message.find({
      conversationId,
      deletedForAllAt: null,
      content: { $regex: escapeSearchRegex(query), $options: 'i' },
      ...(deletedIds.length ? { _id: { $nin: deletedIds } } : {}),
      ...(beforeDate && !Number.isNaN(beforeDate.getTime())
        ? { createdAt: { $lt: beforeDate } }
        : {}),
    })
      .populate(MESSAGE_POPULATE)
      .sort({ createdAt: -1, _id: -1 })
      .limit(safeLimit + 1)
      .lean();
    const { items, hasMore } = pageWithHasMore(rows, safeLimit);
    return {
      items, // newest first
      query,
      limit: safeLimit,
      hasMore,
      nextCursor: items.length ? items[items.length - 1].createdAt : null,
    };
  },

  /** Dedicated shared media/files/voice list for the info drawer. */
  async listConversationAttachments(conversationId, userId, { kind = 'media', limit = 60 } = {}) {
    await assertParticipant(conversationId, userId);
    const types = kind === 'files' ? ['document']
      : kind === 'voice' ? ['voice', 'audio'] : ['image', 'video'];
    const safeLimit = Math.min(100, Math.max(1, limit));
    const rows = await Message.find({
      conversationId, type: { $in: types }, attachmentId: { $ne: null }, deletedForAllAt: null,
    })
      .populate(MESSAGE_POPULATE)
      .sort({ createdAt: -1 })
      .limit(safeLimit + 1)
      .lean();
    const { items, hasMore } = pageWithHasMore(rows, safeLimit);
    return { items: items.reverse(), kind, hasMore };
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

    const recipientIds = await resolveRecipientIds(conversation, senderId);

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

    return publishMessage({
      conversationId,
      senderId,
      recipientIds,
      fields: {
        type: data.type,
        content: data.content || '',
        replyToMessageId: data.replyToMessageId || null,
        attachmentId: data.attachmentId || null,
      },
    });
  },

  /**
   * Forward a message into another conversation the user belongs to.
   * Same gates as sending there (group onlyAdminsCanSend, private mutual
   * follow / block / allowMessages). Media gets a fresh attachment +
   * StorageFile reference row scoped to the TARGET conversation (same
   * provider file, original owner), so target members pass the storage
   * access membership check without gaining access to the source chat.
   */
  async forwardMessage(messageId, userId, targetConversationId) {
    const source = await Message.findById(messageId).lean();
    if (!source || source.deletedForAllAt) throw ApiError.notFound('Message not found');
    if (source.type === 'system') {
      throw ApiError.badRequest('System messages cannot be forwarded', null, 'FORWARD_NOT_ALLOWED');
    }
    await assertParticipant(source.conversationId, userId);
    const member = await assertParticipant(targetConversationId, userId);
    const target = await Conversation.findById(targetConversationId).lean();
    if (!target) throw ApiError.notFound('Conversation not found');
    if (target.type === 'group' && target.onlyAdminsCanSend && member.role !== 'admin') {
      throw ApiError.forbidden('Only group admins can send messages in this group');
    }
    const recipientIds = await resolveRecipientIds(target, userId);

    let attachmentId = null;
    if (source.attachmentId) {
      const attachment = await MessageAttachment.findById(source.attachmentId).lean();
      if (!attachment || attachment.fileDeletedAt) {
        throw ApiError.badRequest('This media is no longer available to forward', null, 'FORWARD_MEDIA_DELETED');
      }
      const file = await StorageFile.findById(attachment.storageFileId).lean();
      if (!file || file.status !== 'active') {
        throw ApiError.badRequest('This media is no longer available to forward', null, 'FORWARD_MEDIA_DELETED');
      }
      const fileRef = await StorageFile.create({
        ownerId: file.ownerId,
        conversationId: targetConversationId,
        provider: file.provider,
        providerFileId: file.providerFileId,
        originalName: file.originalName,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
        isPublic: false,
        referenceCount: 1,
        status: 'active',
      });
      const copy = await MessageAttachment.create({
        conversationId: targetConversationId,
        ownerId: attachment.ownerId,
        storageFileId: fileRef._id,
        fileName: attachment.fileName,
        mimeType: attachment.mimeType,
        sizeBytes: attachment.sizeBytes,
        durationSeconds: attachment.durationSeconds ?? null,
      });
      attachmentId = copy._id;
    } else if (source.type !== 'text') {
      throw ApiError.badRequest('This message has no media to forward', null, 'FORWARD_NOT_ALLOWED');
    }

    return publishMessage({
      conversationId: targetConversationId,
      senderId: userId,
      recipientIds,
      fields: {
        type: source.type,
        content: source.content || '',
        attachmentId,
        forwardedFromId: source._id,
      },
    });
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
      const { mediaCleanup } = await cleanupDeletedMessageMedia(msg, userId);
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
      return { deleted: true, forEveryone: true, mediaCleanup };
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
    const participant = await assertParticipant(msg.conversationId, userId);

    const now = new Date();
    const me = await User.findById(userId).select('privacy.readReceipts').lean();
    const receiptsVisible = me?.privacy?.readReceipts !== false;
    // Watermark of the newest message already read; only messages after it
    // (and up to this one) are newly read. Legacy rows have no watermark:
    // fall back to a receipt anti-join aggregate, once, then it is set.
    const prevWatermark = participant.lastReadMessageAt || null;
    const watermark = nextReadWatermark(prevWatermark, msg.createdAt);
    const advancing = !prevWatermark || new Date(msg.createdAt) > new Date(prevWatermark);

    let unreadUpTo = [];
    if (receiptsVisible && advancing) {
      // ObjectIds (not strings) so the aggregate $match casts correctly.
      const baseFilter = {
        conversationId: msg.conversationId,
        senderId: { $ne: participant.userId },
        deletedForAllAt: null,
      };
      if (prevWatermark) {
        unreadUpTo = await Message.find({
          ...baseFilter,
          createdAt: { $gt: new Date(prevWatermark), $lte: msg.createdAt },
        }).select('_id senderId').lean();
      } else {
        unreadUpTo = await Message.aggregate([
          { $match: { ...baseFilter, createdAt: { $lte: msg.createdAt } } },
          {
            $lookup: {
              from: MessageReceipt.collection.name,
              let: { mid: '$_id' },
              pipeline: [
                {
                  $match: {
                    $expr: {
                      $and: [
                        { $eq: ['$messageId', '$$mid'] },
                        { $eq: ['$userId', participant.userId] },
                        { $ne: ['$readAt', null] },
                      ],
                    },
                  },
                },
                { $limit: 1 },
              ],
              as: 'myReceipt',
            },
          },
          { $match: { myReceipt: { $eq: [] } } },
          { $project: { _id: 1, senderId: 1 } },
        ]);
      }
      if (unreadUpTo.length) {
        await MessageReceipt.bulkWrite(unreadUpTo.map((m) => ({
          updateOne: {
            filter: { messageId: m._id, userId },
            update: { $set: { readAt: now }, $setOnInsert: { deliveredAt: now } },
            upsert: true,
          },
        }))).catch(() => {});
      }
    }

    // Anything newer than the watermark keeps counting as unread.
    const remainingUnread = await Message.countDocuments({
      conversationId: msg.conversationId,
      senderId: { $ne: userId },
      createdAt: { $gt: watermark },
      deletedForAllAt: null,
    });
    await ConversationParticipant.updateOne(
      { conversationId: msg.conversationId, userId },
      {
        $set: {
          unreadCount: remainingUnread,
          lastReadMessageAt: watermark,
          ...(advancing ? { lastReadAt: now } : {}),
        },
      }
    );

    if (receiptsVisible && unreadUpTo.length) {
      // Bulk status promotion: ONE receipt aggregate + two updateMany,
      // instead of a countDocuments + updateOne per message (N+1).
      const [participants, receiptRows] = await Promise.all([
        ConversationParticipant.find({
          conversationId: msg.conversationId, leftAt: null,
        }).select('userId').lean(),
        MessageReceipt.aggregate([
          {
            $match: {
              messageId: { $in: unreadUpTo.map((m) => m._id) },
              readAt: { $ne: null },
            },
          },
          { $group: { _id: '$messageId', readers: { $addToSet: '$userId' } } },
        ]),
      ]);
      const readersByMessageId = new Map(
        receiptRows.map((r) => [String(r._id), new Set(r.readers.map(String))])
      );
      const { fullyReadIds, deliveredIds } = classifyReadStatuses(
        unreadUpTo,
        participants.map((p) => p.userId),
        readersByMessageId
      );
      await Promise.all([
        fullyReadIds.length
          ? Message.updateMany({ _id: { $in: fullyReadIds } }, { $set: { status: 'read' } })
          : null,
        deliveredIds.length
          ? Message.updateMany(
              { _id: { $in: deliveredIds }, status: 'sent' },
              { $set: { status: 'delivered' } }
            )
          : null,
      ]);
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
    if (uniqueMemberIds.length + 1 > MAX_MESSENGER_GROUP_MEMBERS) {
      throw ApiError.badRequest(
        `Messenger groups are limited to ${MAX_MESSENGER_GROUP_MEMBERS} members`,
        null,
        'GROUP_MEMBER_LIMIT'
      );
    }
    await assertGroupMembersAllowed(creatorId, uniqueMemberIds);
    await assertMutualFollowForGroup(creatorId, uniqueMemberIds);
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
    const names = await displayNames([creatorId, ...uniqueMemberIds]);
    const creatorName = names.get(String(creatorId)) || 'A member';
    await postSystemMessage(
      group._id,
      creatorId,
      `👥 ${creatorName} created the group "${name}"`,
      'group'
    );
    if (uniqueMemberIds.length) {
      const addedNames = uniqueMemberIds
        .map((id) => names.get(id) || 'A member')
        .join(', ');
      await postSystemMessage(
        group._id,
        creatorId,
        `➕ ${creatorName} added ${addedNames} to the group`,
        'group'
      );
    }
    const groupObj = typeof group.toObject === 'function' ? group.toObject() : group;
    return { ...stripConversationPublicId(groupObj), ...conversationViewerFields(groupObj, 'admin') };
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
    const shaped = { ...stripConversationPublicId(updated), ...conversationViewerFields(updated, member.role) };
    emitToConversation(groupId, 'group:updated', { group: shaped });
    return shaped;
  },

  /**
   * Group photo (admin only): multipart image upload to Cloudinary
   * (512x512 incoming transformation, old image deleted), or a JSON
   * { avatarUrl } https URL, or { avatarUrl: '' } to clear.
   */
  async updateGroupPhoto(groupId, userId, { file = null, avatarUrl } = {}) {
    const group = await Conversation.findOne({ _id: groupId, type: 'group' })
      .select('_id avatarUrl +avatarPublicId')
      .lean();
    if (!group) throw ApiError.notFound('Group not found');
    const member = await assertParticipant(groupId, userId);
    if (member.role !== 'admin') {
      throw ApiError.forbidden('Only group administrators can change the group photo');
    }

    let nextUrl;
    let nextPublicId = '';
    let uploaded = null;
    if (file?.buffer?.length) {
      if (!cloudinaryProvider.isConfigured()) {
        throw ApiError.serviceUnavailable(
          'Cloudinary is not configured on the server. Group photos are unavailable.',
          'CLOUDINARY_NOT_CONFIGURED'
        );
      }
      uploaded = await cloudinaryProvider.uploadFile({
        buffer: file.buffer,
        folder: `pathshala-cbs/groups/${groupId}`,
        transformation: [
          { width: 512, height: 512, crop: 'fill', gravity: 'auto' },
          { quality: 'auto', fetch_format: 'auto' },
        ],
      });
      nextUrl = uploaded.url;
      nextPublicId = uploaded.publicId;
    } else if (typeof avatarUrl === 'string') {
      if (avatarUrl && !avatarUrl.startsWith('https://')) {
        throw ApiError.badRequest('Group photo URL must use https', null, 'INVALID_AVATAR_URL');
      }
      nextUrl = avatarUrl;
    } else {
      throw ApiError.badRequest('No image uploaded', null, 'NO_IMAGE');
    }

    let updated;
    try {
      updated = await Conversation.findOneAndUpdate(
        { _id: groupId, type: 'group' },
        { $set: { avatarUrl: nextUrl, avatarPublicId: nextPublicId } },
        { new: true }
      ).lean();
      if (!updated) throw ApiError.notFound('Group not found');
    } catch (err) {
      if (uploaded && /^pathshala-cbs\/groups\//.test(uploaded.publicId || '')) {
        await cloudinaryProvider.deleteFile({ publicId: uploaded.publicId }).catch(() => {});
      }
      throw err;
    }
    // Only ever delete ids inside the Messenger-groups folder, so a
    // legacy/foreign publicId can never destroy someone else's image.
    if (
      group.avatarPublicId &&
      group.avatarPublicId !== nextPublicId &&
      /^pathshala-cbs\/groups\/[A-Za-z0-9_\/-]+$/.test(group.avatarPublicId)
    ) {
      await cloudinaryProvider
        .deleteFile({ publicId: group.avatarPublicId })
        .catch(() => {});
    }
    const { avatarPublicId: _avatarPublicId, ...safeGroup } = updated || {};
    emitToConversation(groupId, 'group:updated', { group: safeGroup });
    return safeGroup;
  },

  async addGroupMembers(groupId, actorId, memberIds) {
    const group = await Conversation.findOne({ _id: groupId, type: 'group' })
      .select('name')
      .lean();
    if (!group) throw ApiError.notFound('Group not found');
    const actor = await assertParticipant(groupId, actorId);
    if (actor.role !== 'admin') {
      throw ApiError.forbidden('Only group administrators can add members');
    }
    const uniqueIds = [...new Set(memberIds.map(String))].filter((id) => id !== String(actorId));
    const existing = await ConversationParticipant.find({ conversationId: groupId, leftAt: null })
      .select('userId')
      .lean();
    const existingIds = new Set(existing.map((r) => String(r.userId)));
    // Already-active members are a no-op and are not re-gated.
    const newIds = uniqueIds.filter((id) => !existingIds.has(id));
    if (existing.length + newIds.length > MAX_MESSENGER_GROUP_MEMBERS) {
      throw ApiError.badRequest(
        `Messenger groups are limited to ${MAX_MESSENGER_GROUP_MEMBERS} members`,
        null,
        'GROUP_MEMBER_LIMIT'
      );
    }
    await assertGroupMembersAllowed(actorId, newIds, existing.map((r) => r.userId));
    await assertMutualFollowForGroup(actorId, newIds);
    const ops = newIds.map((uid) => ({
      updateOne: {
        filter: { conversationId: groupId, userId: uid },
        update: { $set: { leftAt: null }, $setOnInsert: { role: 'member' } },
        upsert: true,
      },
    }));
    if (ops.length) await ConversationParticipant.bulkWrite(ops);
    for (const uid of newIds) {
      emitToUser(uid, 'group:added', { conversationId: String(groupId), name: group?.name || '' });
    }
    if (newIds.length) {
      const names = await displayNames([actorId, ...newIds]);
      const actorName = names.get(String(actorId)) || 'A member';
      const addedNames = newIds.map((id) => names.get(id) || 'A member').join(', ');
      await postSystemMessage(
        groupId,
        actorId,
        `➕ ${actorName} added ${addedNames} to the group`,
        'group'
      );
    }
    emitToConversation(groupId, 'group:members_added', { groupId: String(groupId), memberIds: newIds });
    return { added: newIds.length, memberIds: newIds };
  },

  /**
   * Remove a member, or leave (actor === target). Private chats are
   * rejected: this only operates on group conversations. When the
   * last admin leaves/is removed while members remain, adminship
   * transfers automatically to the oldest remaining participant.
   */
  async removeGroupMember(groupId, actorId, targetUserId) {
    const group = await Conversation.findOne({ _id: groupId, type: 'group' })
      .select('_id name')
      .lean();
    if (!group) throw ApiError.notFound('Group not found');
    const actor = await assertParticipant(groupId, actorId);
    const isSelfLeave = String(actorId) === String(targetUserId);
    if (!isSelfLeave && actor.role !== 'admin') {
      throw ApiError.forbidden('Only group administrators can remove other members');
    }
    const target = await ConversationParticipant.findOne({
      conversationId: groupId, userId: targetUserId, leftAt: null,
    }).lean();
    if (!target) throw ApiError.notFound('Member not found in this group');

    await ConversationParticipant.updateOne(
      { conversationId: groupId, userId: targetUserId },
      { $set: { leftAt: new Date() } }
    );

    // Admin transfer: last admin gone but members remain -> promote
    // the oldest remaining participant so the group is never orphaned.
    let newAdminId = null;
    if (target.role === 'admin') {
      const remainingAdmins = await ConversationParticipant.countDocuments({
        conversationId: groupId, role: 'admin', leftAt: null,
      });
      if (remainingAdmins === 0) {
        const oldest = await ConversationParticipant.findOne({
          conversationId: groupId, leftAt: null,
        })
          .sort({ createdAt: 1, _id: 1 })
          .select('userId')
          .lean();
        if (oldest) {
          newAdminId = String(oldest.userId);
          await ConversationParticipant.updateOne(
            { conversationId: groupId, userId: oldest.userId, leftAt: null },
            { $set: { role: 'admin' } }
          );
        }
      }
    }

    const names = await displayNames([
      actorId,
      targetUserId,
      ...(newAdminId ? [newAdminId] : []),
    ]);
    const actorName = names.get(String(actorId)) || 'A member';
    const targetName = names.get(String(targetUserId)) || 'A member';
    await postSystemMessage(
      groupId,
      actorId,
      isSelfLeave
        ? `👋 ${targetName} left the group`
        : `➖ ${actorName} removed ${targetName} from the group`,
      'group'
    );
    if (newAdminId) {
      await postSystemMessage(
        groupId,
        actorId,
        `👑 ${names.get(newAdminId) || 'A member'} is now a group admin`,
        'group'
      );
      emitToUser(newAdminId, 'group:member_role', {
        groupId: String(groupId),
        conversationId: String(groupId),
        userId: newAdminId,
        role: 'admin',
        actorId: String(actorId),
      });
    }

    evictUserFromConversation(targetUserId, groupId);
    // Kill anyone-with-link media access for the removed/left member.
    import('./storage.service.js')
      .then((m) => m.storageService?.revokeLinkAccessForConversationUser?.(groupId, targetUserId))
      .catch(() => {});
    emitToUser(targetUserId, 'group:member_removed', {
      groupId: String(groupId), userId: String(targetUserId),
    });
    emitToConversation(groupId, 'group:member_removed', {
      groupId: String(groupId),
      userId: String(targetUserId),
    });
    return { removed: true, left: isSelfLeave, newAdminId };
  },

  /** Leave a Messenger group (adminship auto-transfers, see above). */
  async leaveGroup(groupId, userId) {
    return this.removeGroupMember(groupId, userId, userId);
  },

  /**
   * Promote a group member to admin or demote an admin to member.
   * Actor must be a current group admin; the last admin cannot be
   * demoted (including self-demotion) — promote someone else first.
   */
  async setGroupMemberRole(groupId, actorId, targetUserId, role) {
    if (!['admin', 'member'].includes(role)) {
      throw ApiError.badRequest('role must be "admin" or "member"', null, 'INVALID_ROLE');
    }
    const group = await Conversation.findOne({ _id: groupId, type: 'group' }).select('_id').lean();
    if (!group) throw ApiError.notFound('Group not found');
    const actor = await assertParticipant(groupId, actorId);
    if (actor.role !== 'admin') {
      throw ApiError.forbidden('Only group administrators can change member roles', 'GROUP_ADMIN_REQUIRED');
    }
    const target = await ConversationParticipant.findOne({
      conversationId: groupId, userId: targetUserId, leftAt: null,
    }).lean();
    if (!target) throw ApiError.notFound('Member not found in this group');
    if (target.role === role) {
      return { groupId: String(groupId), userId: String(targetUserId), role, changed: false };
    }
    if (role === 'member') {
      const adminCount = await ConversationParticipant.countDocuments({
        conversationId: groupId, role: 'admin', leftAt: null,
      });
      if (adminCount <= 1) {
        throw ApiError.badRequest(
          'The last admin cannot be demoted. Make another member admin first.',
          null, 'LAST_ADMIN'
        );
      }
    }
    await ConversationParticipant.updateOne(
      { conversationId: groupId, userId: targetUserId, leftAt: null },
      { $set: { role } }
    );
    const payload = {
      groupId: String(groupId),
      conversationId: String(groupId),
      userId: String(targetUserId),
      role,
      actorId: String(actorId),
    };
    emitToConversation(groupId, 'group:member_role', payload);
    emitToUser(targetUserId, 'group:member_role', payload);
    return { groupId: String(groupId), userId: String(targetUserId), role, changed: true };
  },
};
