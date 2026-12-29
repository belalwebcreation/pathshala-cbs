import { Server } from 'socket.io';
import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { COOKIE_NAMES, MEMBER_STATUS } from '../constants/index.js';
import { ConversationParticipant } from '../models/ConversationParticipant.js';
import { Follow } from '../models/Follow.js';
import { Message } from '../models/Message.js';
import { MessageReceipt } from '../models/MessageReceipt.js';
import { User } from '../models/User.js';
import { userRepository } from '../repositories/user.repository.js';
import { loadViewablePost } from '../services/feedAccess.service.js';
import { verifyAccessToken } from '../services/token.service.js';
import { logger } from '../utils/logger.js';

let io = null;
const onlineUsers = new Map(); // userId -> Set<socketId> (swap to Redis adapter for horizontal scaling)
const liveSockets = new Map(); // userId -> Map<socketId, socket>

export const TYPING_THROTTLE_MS = 1500;

/**
 * Per-conversation typing throttle. `state` is a Map<conversationId, lastStartAt>
 * owned by one socket: a typing:start in conversation A must never swallow a
 * typing:start in conversation B. typing:stop always passes and clears the
 * entry so the next start is emitted immediately.
 */
export function shouldEmitTyping(state, conversationId, typing, now = Date.now()) {
  const key = String(conversationId);
  if (!typing) {
    state.delete(key);
    return true;
  }
  const last = state.get(key);
  if (last != null && now - last < TYPING_THROTTLE_MS) return false;
  state.set(key, now);
  return true;
}

/** Conversations this socket still owes a typing:stop for (on disconnect). */
export function typingConversationsToStop(state) {
  return [...state.keys()];
}

/**
 * Presence audience: ONLY mutual-follow partners and people sharing a
 * conversation with the user. Presence is never broadcast site-wide.
 */
export function presenceAudienceIds({ selfId, conversationPartnerIds = [], mutualIds = [] } = {}) {
  const audience = new Set();
  for (const id of [...conversationPartnerIds, ...mutualIds]) {
    const key = String(id);
    if (key && key !== String(selfId)) audience.add(key);
  }
  return [...audience];
}

async function loadPresenceAudience(userId) {
  const [memberships, iFollow, followsMe] = await Promise.all([
    ConversationParticipant.find({ userId, leftAt: null }).select('conversationId').lean(),
    Follow.find({ followerId: userId }).select('followingId').lean(),
    Follow.find({ followingId: userId }).select('followerId').lean(),
  ]);
  const followerIds = new Set(followsMe.map((f) => String(f.followerId)));
  const mutualIds = iFollow
    .map((f) => String(f.followingId))
    .filter((id) => followerIds.has(id));
  const conversationIds = memberships.map((m) => m.conversationId);
  const partners = conversationIds.length
    ? await ConversationParticipant.find({
        conversationId: { $in: conversationIds },
        userId: { $ne: userId },
        leftAt: null,
      }).select('userId').lean()
    : [];
  return presenceAudienceIds({
    selfId: userId,
    conversationPartnerIds: partners.map((p) => p.userId),
    mutualIds,
  });
}

/**
 * Send presence:update to the user's audience only.
 * `forceOffline` clears a stale "online" after the user hides their status.
 */
async function broadcastPresence(userId, online, { lastSeen = null, showOnline = true, showLastSeen = true, forceOffline = false } = {}) {
  if (!io) return;
  if (!forceOffline && !showOnline) return;
  const payload = {
    userId: String(userId),
    online: forceOffline ? false : online,
    ...(!online && lastSeen && showLastSeen && !forceOffline ? { lastSeen } : {}),
  };
  const audience = await loadPresenceAudience(userId).catch(() => []);
  for (const id of audience) emitToUser(id, 'presence:update', payload);
}

async function applyPrivacyFlags(socket) {
  const me = await User.findById(socket.userId).select('privacy fullName').lean().catch(() => null);
  socket.showOnline = me?.privacy?.showOnlineStatus !== false;
  socket.showLastSeen = me?.privacy?.showLastSeen !== false;
  socket.displayName = me?.fullName || socket.displayName || '';
  return me;
}

/**
 * Re-read privacy flags for every live socket of a user and re-broadcast.
 * Called from the `presence:refresh` socket event and from
 * userService.updateSettings, so toggling "show online status" takes
 * effect immediately instead of on the next reconnect.
 */
export async function refreshPresenceForUser(userId) {
  const sockets = liveSockets.get(String(userId));
  if (!sockets?.size) return { refreshed: 0 };
  let showOnline = true;
  let showLastSeen = true;
  for (const socket of sockets.values()) {
    await applyPrivacyFlags(socket);
    showOnline = socket.showOnline;
    showLastSeen = socket.showLastSeen;
  }
  if (showOnline) {
    await broadcastPresence(userId, true, { showOnline, showLastSeen });
  } else {
    // Clear any stale online dot partners may still be showing.
    await broadcastPresence(userId, false, { forceOffline: true });
  }
  return { refreshed: sockets.size, showOnline, showLastSeen };
}

function parseCookieHeader(cookieHeader = '') {
  const result = {};
  for (const part of cookieHeader.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k) result[k] = decodeURIComponent(v.join('='));
  }
  return result;
}

export function initSocketServer(httpServer) {
  io = new Server(httpServer, {
    cors: {
      origin: env.clientOrigins,
      credentials: true,
    },
  });

  // Authenticate every Socket.IO connection via HTTP-only cookie or
  // handshake token, AND re-check account status: a banned/suspended/
  // deleted member's still-valid access token must not open a socket.
  io.use(async (socket, next) => {
    try {
      const cookies = parseCookieHeader(socket.handshake.headers?.cookie);
      const token =
        socket.handshake.auth?.token || cookies[COOKIE_NAMES.ACCESS_TOKEN];
      if (!token) {
        return next(new Error('Authentication required'));
      }
      const payload = verifyAccessToken(token);
      const user = await User.findById(payload.sub)
        .select('role status deletedAt')
        .lean()
        .catch(() => null);
      if (!user || user.deletedAt) {
        return next(new Error('Account not found'));
      }
      if (user.status === MEMBER_STATUS.BANNED || user.status === MEMBER_STATUS.SUSPENDED) {
        return next(new Error('Account is not active'));
      }
      socket.userId = String(payload.sub);
      socket.userRole = user.role;
      return next();
    } catch {
      return next(new Error('Invalid or expired socket token'));
    }
  });

  io.on('connection', async (socket) => {
    const { userId } = socket;
    socket.join(`user:${userId}`);
    socket.typingState = new Map(); // conversationId -> last typing:start emit
    if (!liveSockets.has(userId)) liveSockets.set(userId, new Map());
    liveSockets.get(userId).set(socket.id, socket);
    // Privacy: users who hide online status are never broadcast, and a
    // snapshot only contains audience members (mutual follows +
    // conversation partners) who allow it.
    await applyPrivacyFlags(socket);
    if (!socket.connected) return; // revoked while connecting

    const isFirstSocket = !onlineUsers.has(userId);
    if (isFirstSocket) onlineUsers.set(userId, new Set());
    onlineUsers.get(userId).add(socket.id);
    if (isFirstSocket) {
      broadcastPresence(userId, true, {
        showOnline: socket.showOnline,
        showLastSeen: socket.showLastSeen,
      }).catch(() => {});
    }

    // Snapshot: only audience members who are online and show their status.
    const audience = await loadPresenceAudience(userId).catch(() => []);
    const candidates = audience.filter((id) => onlineUsers.has(id));
    const privacyRows = candidates.length
      ? await User.find({ _id: { $in: candidates } }).select('privacy.showOnlineStatus').lean().catch(() => [])
      : [];
    const hidden = new Set(
      privacyRows.filter((u) => u.privacy?.showOnlineStatus === false).map((u) => String(u._id))
    );
    const onlineUserIds = candidates.filter((id) => !hidden.has(id));
    if (socket.showOnline) onlineUserIds.push(userId);
    socket.emit('presence:snapshot', { onlineUserIds });

    socket.on('presence:ping', () => {
      if (!onlineUsers.has(userId)) {
        onlineUsers.set(userId, new Set());
        broadcastPresence(userId, true, {
          showOnline: socket.showOnline,
          showLastSeen: socket.showLastSeen,
        }).catch(() => {});
      }
      onlineUsers.get(userId).add(socket.id);
    });

    // Client emits this right after saving privacy settings (the settings
    // API also triggers refreshPresenceForUser server-side).
    socket.on('presence:refresh', async (ack) => {
      try {
        const result = await refreshPresenceForUser(userId);
        ack?.({ ok: true, ...result });
      } catch {
        ack?.({ ok: false, error: 'Failed to refresh presence' });
      }
    });

    // Verify conversation membership server-side before joining any room
    socket.on('conversation:join', async (conversationId, ack) => {
      try {
        if (!conversationId || !mongoose.isValidObjectId(conversationId)) {
          ack?.({ ok: false, error: 'Invalid conversation' });
          return;
        }
        const isMember = await ConversationParticipant.exists({
          conversationId,
          userId,
          leftAt: null,
        });
        if (!isMember) {
          ack?.({ ok: false, error: 'Not authorized for this conversation' });
          return;
        }
        socket.join(`conv:${conversationId}`);
        ack?.({ ok: true });
      } catch {
        ack?.({ ok: false, error: 'Failed to join room' });
      }
    });

    const emitTypingStop = (conversationId) => {
      io.to(`conv:${conversationId}`).emit('typing:update', {
        conversationId: String(conversationId),
        userId,
        userName: socket.displayName || '',
        typing: false,
      });
    };

    // Live post room: join only if the viewer may see the post (same
    // visibility/block/banned rules as GET /posts/:id). Receives
    // post:comment, post:comment_deleted, post:reaction, post:share.
    socket.on('post:join', async (postId, ack) => {
      try {
        if (!postId || !mongoose.isValidObjectId(postId)) {
          ack?.({ ok: false, error: 'Invalid post' });
          return;
        }
        await loadViewablePost(postId, { id: userId, role: socket.userRole }, {
          select: 'authorId status visibility',
        });
        socket.join(`post:${postId}`);
        ack?.({ ok: true });
      } catch {
        ack?.({ ok: false, error: 'Not authorized for this post' });
      }
    });

    socket.on('post:leave', (postId) => {
      if (postId && mongoose.isValidObjectId(postId)) {
        socket.leave(`post:${postId}`);
      }
    });

    socket.on('conversation:leave', (conversationId) => {
      if (conversationId && mongoose.isValidObjectId(conversationId)) {
        if (socket.typingState.delete(String(conversationId))) {
          emitTypingStop(conversationId);
        }
        socket.leave(`conv:${conversationId}`);
      }
    });

    const emitTyping = (payload, typing) => {
      const conversationId = payload?.conversationId;
      if (!conversationId || !mongoose.isValidObjectId(conversationId)) return;
      if (!socket.rooms.has(`conv:${conversationId}`)) return;
      if (!shouldEmitTyping(socket.typingState, conversationId, typing)) return;
      socket.to(`conv:${conversationId}`).emit('typing:update', {
        conversationId, userId, userName: socket.displayName || '', typing,
      });
    };
    socket.on('typing:start', (payload) => emitTyping(payload, true));
    socket.on('typing:stop', (payload) => emitTyping(payload, false));

    socket.on('message:delivered', async (payload) => {
      try {
        const messageId = payload?.messageId;
        if (!messageId || !mongoose.isValidObjectId(messageId)) return;
        const msg = await Message.findById(messageId).select('conversationId senderId status').lean();
        if (!msg || String(msg.senderId) === userId) return;
        const member = await ConversationParticipant.exists({
          conversationId: msg.conversationId, userId, leftAt: null,
        });
        if (!member) return;
        await MessageReceipt.updateOne(
          { messageId, userId },
          { $setOnInsert: { deliveredAt: new Date() } },
          { upsert: true }
        );
        if (msg.status === 'sent') {
          await Message.updateOne({ _id: messageId, status: 'sent' }, { $set: { status: 'delivered' } });
          emitToConversation(msg.conversationId, 'message:receipt', {
            conversationId: String(msg.conversationId), messageId: String(messageId),
            userId, delivered: true,
          });
        }
      } catch { /* malformed payloads must never crash the socket */ }
    });

    socket.on('disconnect', () => {
      // Never leave a stuck "typing…" behind.
      for (const conversationId of typingConversationsToStop(socket.typingState || new Map())) {
        emitTypingStop(conversationId);
      }
      socket.typingState?.clear();
      const mine = liveSockets.get(userId);
      if (mine) {
        mine.delete(socket.id);
        if (mine.size === 0) liveSockets.delete(userId);
      }
      const sockets = onlineUsers.get(userId);
      if (sockets) {
        sockets.delete(socket.id);
        if (sockets.size === 0) {
          onlineUsers.delete(userId);
          const lastSeen = new Date().toISOString();
          userRepository.updateLastSeen(userId).catch(() => {});
          broadcastPresence(userId, false, {
            lastSeen,
            showOnline: socket.showOnline,
            showLastSeen: socket.showLastSeen,
          }).catch(() => {});
        }
      }
    });
  });

  logger.info('Socket.IO server initialized with JWT auth & room authorization');
  return io;
}

export function emitToConversation(conversationId, event, payload) {
  if (!io) return;
  io.to(`conv:${conversationId}`).emit(event, payload);
}

export function emitToPost(postId, event, payload) {
  if (!io) return;
  io.to(`post:${postId}`).emit(event, payload);
}

/**
 * Broadcast to every connected socket. NOT for visibility-scoped content
 * (feed posts): use emitToUsers with an audience computed from the post's
 * visibility/block rules instead.
 */
export function emitToFeed(event, payload) {
  if (!io) return;
  io.emit(event, payload);
}

/** Emit to specific users only (all of each user's live sockets). */
export function emitToUsers(userIds, event, payload) {
  if (!io) return;
  for (const userId of userIds || []) {
    io.to(`user:${userId}`).emit(event, payload);
  }
}

/** Currently connected users, one entry per user: [{ id, role }]. */
export function getOnlineUsers() {
  const users = [];
  for (const [userId, sockets] of liveSockets) {
    const socket = sockets.values().next().value;
    users.push({ id: String(userId), role: socket?.userRole || null });
  }
  return users;
}

export function emitToUser(userId, event, payload) {
  if (!io) return;
  io.to(`user:${userId}`).emit(event, payload);
}

export function isUserOnline(userId) {
  return onlineUsers.has(String(userId));
}

export function getOnlineUserIds() {
  return [...onlineUsers.keys()];
}

/** Force a removed member's live sockets out of the conversation room. */
export function evictUserFromConversation(userId, conversationId) {
  if (!io) return;
  io.in(`user:${userId}`).socketsLeave(`conv:${conversationId}`);
}

/**
 * Force-disconnect every live socket of a user. Called when the
 * account is banned/suspended, sessions are revoked (logout-all,
 * password reset/change, account deletion) or the role changes, so a
 * still-open socket cannot keep receiving messages on a dead session.
 */
export function disconnectUserSockets(userId, reason = 'session_revoked') {
  const sockets = liveSockets.get(String(userId));
  if (!sockets?.size) return 0;
  let count = 0;
  for (const socket of [...sockets.values()]) {
    try {
      socket.emit('auth:revoked', { reason });
      socket.disconnect(true);
      count += 1;
    } catch { /* already gone */ }
  }
  return count;
}
