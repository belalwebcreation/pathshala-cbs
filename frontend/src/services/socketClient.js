import { io } from 'socket.io-client';
import { env } from '@/config/env';
import { getAccessToken } from '@/services/apiClient';

let socketInstance = null;

/**
 * Lazy Socket.IO client, cookie-authenticated (backend reads the
 * access-token cookie from the handshake; withCredentials sends it).
 * When VITE_SOCKET_URL is empty the socket targets the page origin,
 * which the Vite dev proxy forwards to the backend.
 */
export function getSocket() {
  if (!socketInstance) {
    socketInstance = io(env.socketUrl || undefined, {
      autoConnect: false,
      withCredentials: true,
      auth: (cb) => cb({ token: getAccessToken() || undefined }),
      transports: ['websocket', 'polling'],
      reconnectionAttempts: Infinity,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 10000,
    });
  }
  return socketInstance;
}

export function connectSocket() {
  const socket = getSocket();
  if (!socket.connected) socket.connect();
  return socket;
}

export function disconnectSocket() {
  if (socketInstance) {
    socketInstance.removeAllListeners();
    socketInstance.disconnect();
    socketInstance = null;
  }
}

export function isSocketConnected() {
  return Boolean(socketInstance?.connected);
}
