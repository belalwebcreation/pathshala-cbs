import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { COOKIE_NAMES } from '../constants/index.js';
import mongoose from 'mongoose';
import { ConversationParticipant } from '../models/ConversationParticipant.js';
import { Message } from '../models/Message.js';
import { MessageReceipt } from '../models/MessageReceipt.js';
import { User } from '../models/User.js';
import { userRepository } from '../repositories/user.repository.js';
import { verifyAccessToken } from '../services/token.service.js';
import { logger } from '../utils/logger.js';

let io = null;
const onlineUsers = new Map(); // userId -> Set<socketId> (swap to Redis adapter for horizontal scaling)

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

  // Authenticate every Socket.IO connection via HTTP-only cookie or handshake token
  io.use((socket, next) => {
    try {
      const cookies = parseCookieHeader(socket.handshake.headers?.cookie);
      const token =
        socket.handshake.auth?.token || cookies[COOKIE_NAMES.ACCESS_TOKEN];
      if (!token) {
        return next(new Error('Authentication required'));
      }
      const payload = verifyAccessToken(token);
      socket.userId = String(payload.sub);
      socket.userRole = payload.role;
      return next();
    } catch {
      return next(new Error('Invalid or expired socket token'));
    }
  });

  io.on('connection', async (socket) => {
    const { userId } = socket;
    socket.join(`user:${userId}`);
    // Privacy: users who hide online status are never broadcast, and a
    // snapshot only contains users who allow it. Presence is also only
    // relevant to conversation partners; clients ignore unknown ids, and
    // the API strips presence per-user privacy flags as a second layer.
    const me = await User.findById(userId).select('privacy fullName').lean().catch(() => null);
    socket.showOnline = me?.privacy?.showOnlineStatus !== false;
    socket.showLastSeen = me?.privacy?.showLastSeen !== false;
    socket.displayName = me?.fullName || '';
    const broadcastPresence = (online, lastSeen) => {
      if (!socket.showOnline) return;
      io.emit('presence:update', { userId, online, ...(online || !socket.showLastSeen ? {} : { lastSeen }) });
    };
    socket.broadcastPresence = broadcastPresence;

    if (!onlineUsers.has(userId)) {
      onlineUsers.set(userId, new Set());
      broadcastPresence(true);
    }
    onlineUsers.get(userId).add(socket.id);
    const visibleOnline = [];
    for (const id of onlineUsers.keys()) {
      if (id === userId) { if (socket.showOnline) visibleOnline.push(id); continue; }
      visibleOnline.push(id); // filtered below by privacy lookup
    }
    const privacyRows = visibleOnline.length
      ? await User.find({ _id: { $in: visibleOnline } }).select('privacy.showOnlineStatus').lean().catch(() => [])
      : [];
    const hidden = new Set(privacyRows.filter((u) => u.privacy?.showOnlineStatus === false).map((u) => String(u._id)));
    socket.emit('presence:snapshot', { onlineUserIds: visibleOnline.filter((id) => !hidden.has(id)) });
    socket.on('presence:ping', () => {
      if (!onlineUsers.has(userId)) {
        onlineUsers.set(userId, new Set());
        broadcastPresence(true);
      }
      onlineUsers.get(userId).add(socket.id);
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

    socket.on('conversation:leave', (conversationId) => {
      if (conversationId && mongoose.isValidObjectId(conversationId)) {
        socket.leave(`conv:${conversationId}`);
      }
    });

    let lastTypingAt = 0;
    const emitTyping = (payload, typing) => {
      const conversationId = payload?.conversationId;
      if (!conversationId || !mongoose.isValidObjectId(conversationId)) return;
      const now = Date.now();
      if (typing && now - lastTypingAt < 1500) return; // throttle
      if (typing) lastTypingAt = now;
      if (socket.rooms.has(`conv:${conversationId}`)) {
        socket.to(`conv:${conversationId}`).emit('typing:update', {
          conversationId, userId, userName: socket.displayName || '', typing,
        });
      }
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
      const sockets = onlineUsers.get(userId);
      if (sockets) {
        sockets.delete(socket.id);
        if (sockets.size === 0) {
          onlineUsers.delete(userId);
          const lastSeen = new Date().toISOString();
          userRepository.updateLastSeen(userId).catch(() => {});
          socket.broadcastPresence?.(false, lastSeen);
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
