import { useEffect } from 'react';
import { getSocket } from '@/services/socketClient';
import { useFeedStore } from '@/store/useFeedStore';

/**
 * Live post room subscription: post:join on mount, post:leave on
 * unmount, with post:reaction / post:share / post:comment /
 * post:comment_updated / post:comment_deleted / post:deleted
 * applied to the feed store.
 *
 * Used by PostDetail (always) and by a PostCard while its comments
 * are open — joining a room for every card in a feed would mean a
 * server-side visibility check per card.
 *
 * Rooms are refcounted (the same post can be mounted twice, e.g.
 * detail + an open card, and StrictMode double-mounts), listeners
 * are bound once per socket instance (disconnectSocket() drops the
 * instance and its listeners), and rooms are re-joined on reconnect
 * because server-side room membership does not survive a drop.
 */
const roomRefs = new Map(); // postId -> mount count
let boundSocket = null;

function bindListeners(socket) {
  if (boundSocket === socket) return;
  boundSocket = socket;
  const store = () => useFeedStore.getState();
  socket.on('post:reaction', (payload) => store().applyPostReaction(payload));
  socket.on('post:share', (payload) => store().applyPostShare(payload));
  socket.on('post:comment', (payload) => store().applyPostComment(payload));
  // Edited comment/reply. Listen to both the post:-prefixed room
  // event and the bare name; applyPostCommentUpdated is idempotent.
  socket.on('post:comment_updated', (payload) => store().applyPostCommentUpdated(payload));
  socket.on('comment_updated', (payload) => store().applyPostCommentUpdated(payload));
  socket.on('post:comment_deleted', (payload) => store().applyPostCommentDeleted(payload));
  socket.on('post:deleted', (payload) => store().applyPostDeleted(payload));
  socket.on('connect', () => {
    // Re-join every room still mounted after a reconnect. A join
    // emitted while offline is buffered by socket.io and may also
    // arrive; joining the same room twice is a no-op server-side.
    for (const postId of roomRefs.keys()) socket.emit('post:join', postId);
  });
}

export function usePostRealtime(postId, enabled = true) {
  useEffect(() => {
    if (!postId || !enabled) return undefined;
    const socket = getSocket();
    bindListeners(socket);
    const count = (roomRefs.get(postId) || 0) + 1;
    roomRefs.set(postId, count);
    if (count === 1) socket.emit('post:join', postId);
    return () => {
      const next = (roomRefs.get(postId) || 1) - 1;
      if (next <= 0) {
        roomRefs.delete(postId);
        socket.emit('post:leave', postId);
      } else {
        roomRefs.set(postId, next);
      }
    };
  }, [postId, enabled]);
}
