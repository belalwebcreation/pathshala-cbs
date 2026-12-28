import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { COOKIE_NAMES } from '../constants/index.js';
import { ConversationParticipant } from '../models/ConversationParticipant.js';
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

  io.on('connection', (socket) => {
    const { userId } = socket;
    socket.join(`user:${userId}`);

    if (!onlineUsers.has(userId)) {
      onlineUsers.set(userId, new Set());
      io.emit('presence:update', { userId, online: true });
    }
    onlineUsers.get(userId).add(socket.id);
    // Snapshot: a user who connected earlier never re-broadcasts, so a
    // fresh client would otherwise see them offline with an old lastSeen.
    socket.emit('presence:snapshot', { onlineUserIds: [...onlineUsers.keys()] });
    socket.on('presence:ping', () => {
      if (!onlineUsers.has(userId)) {
        onlineUsers.set(userId, new Set());
        io.emit('presence:update', { userId, online: true });
      }
      onlineUsers.get(userId).add(socket.id);
    });

    // Verify conversation membership server-side before joining any room
    socket.on('conversation:join', async (conversationId, ack) => {
      try {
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
      socket.leave(`conv:${conversationId}`);
    });

    socket.on('typing:start', ({ conversationId }) => {
      if (socket.rooms.has(`conv:${conversationId}`)) {
        socket.to(`conv:${conversationId}`).emit('typing:update', {
          conversationId,
          userId,
          typing: true,
        });
      }
    });

    socket.on('typing:stop', ({ conversationId }) => {
      if (socket.rooms.has(`conv:${conversationId}`)) {
        socket.to(`conv:${conversationId}`).emit('typing:update', {
          conversationId,
          userId,
          typing: false,
        });
      }
    });

    socket.on('disconnect', () => {
      const sockets = onlineUsers.get(userId);
      if (sockets) {
        sockets.delete(socket.id);
        if (sockets.size === 0) {
          onlineUsers.delete(userId);
          const lastSeen = new Date().toISOString();
          userRepository.updateLastSeen(userId).catch(() => {});
          io.emit('presence:update', { userId, online: false, lastSeen });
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
