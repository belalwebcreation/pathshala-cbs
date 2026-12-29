import { useEffect } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HelmetProvider } from 'react-helmet-async';
import { toast, Toaster } from 'sonner';
import { useUiStore } from '@/store/useUiStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useMemberStore } from '@/store/useMemberStore';
import { useMessagingStore } from '@/store/useMessagingStore';
import { connectSocket, disconnectSocket, getSocket } from '@/services/socketClient';
import { normalizeMessage, queryKeys } from '@/services/api';
import { ErrorBoundary } from '@/components/common/ErrorBoundary';
import { InAppBrowserBanner } from '@/components/common/InAppBrowserBanner';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60, // 1 min
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

/**
 * Session bootstrap + realtime wiring (Phase 12):
 * - GET /auth/me on load (401 refresh-retry is in the axios interceptor)
 * - Socket.IO connects only after auth; presence/typing/message events
 *   update the messaging store and invalidate query caches
 * - When the socket is offline, notifications/conversations poll instead
 */
function SessionBootstrap() {
  const checkSession = useAuthStore((s) => s.checkSession);
  const userId = useAuthStore((s) => s.user?.id || '');

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  useEffect(() => {
    if (!userId) {
      disconnectSocket();
      useMessagingStore.getState().setSocketConnected(false);
      return undefined;
    }

    const socket = connectSocket();
    const messaging = () => useMessagingStore.getState();

    let hasConnectedOnce = false;
    const onConnect = () => {
      messaging().setSocketConnected(true);
      const activeId = messaging().activeConversationId;
      if (activeId) socket.emit('conversation:join', activeId);
      // Reconnect: events may have been missed while offline —
      // merge-refresh notifications (badge count included).
      if (hasConnectedOnce) {
        useMemberStore.getState().refreshNotifications().catch(() => {});
      }
      hasConnectedOnce = true;
    };
    const onDisconnect = () => messaging().setSocketConnected(false);
    // Server cut this socket (ban/suspend/logout-all/password change/
    // deletion): drop the local session instead of reconnect-looping.
    const onAuthRevoked = () => {
      disconnectSocket();
      useAuthStore.getState().clearSession();
    };
    const onConnectError = () => messaging().setSocketConnected(false);
    const onPresence = (payload) => messaging().applyPresence(payload);
    const onPresenceSnapshot = (payload) =>
      messaging().applyPresenceSnapshot(payload?.onlineUserIds || []);
    const heartbeat = setInterval(() => {
      if (socket.connected) socket.emit('presence:ping');
    }, 25000);
    const onTyping = (payload) => messaging().applyTyping(payload);
    const onMessageNew = ({ conversationId, message }) => {
      const normalized = normalizeMessage(
        { ...message, conversationId: message.conversationId || conversationId },
        userId
      );
      // Store already applied it — invalidating here refetched the whole
      // inbox + message list on every message (main chat-slowness cause).
      messaging().applyIncomingMessage(normalized);
    };
    const onMessageUpdated = ({ message }) =>
      messaging().applyMessageUpdated(normalizeMessage(message, userId));
    const onMessageDeleted = (payload) => messaging().applyMessageDeleted(payload);
    const onMessageReaction = (payload) => messaging().applyMessageReaction(payload);
    const onMessageReceipt = (payload) => messaging().applyMessageReceipt(payload);
    // Patch/refetch only the affected group — a full inbox reload on
    // every group event was the same slowness as conversation:updated.
    const onGroupAdded = (payload) => messaging().applyGroupEvent('group:added', payload);
    const onGroupUpdated = (payload) => messaging().applyGroupEvent('group:updated', payload);
    const onGroupMembersAdded = (payload) =>
      messaging().applyGroupEvent('group:members_added', payload);
    const onGroupMemberRemoved = (payload) =>
      messaging().applyGroupEvent('group:member_removed', payload);
    // Realtime notifications patch the store in place (deduped
    // insert / read / delete sync) instead of refetching the whole
    // list on every event. A merge-refresh only runs when the socket
    // payload's actor was not populated, to fill in name/avatar.
    let notificationRefreshTimer = null;
    const scheduleNotificationRefresh = () => {
      if (notificationRefreshTimer) return;
      notificationRefreshTimer = setTimeout(() => {
        notificationRefreshTimer = null;
        useMemberStore.getState().refreshNotifications().catch(() => {});
      }, 800);
    };
    const onNotification = (payload) => {
      const { needsActorRefresh } =
        useMemberStore.getState().applyNotificationNew(payload);
      if (needsActorRefresh) scheduleNotificationRefresh();
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
      if (payload?.notification?.type === 'follow_back') {
        const isBangla = useUiStore.getState().lang !== 'en';
        toast.success(
          isBangla
            ? '🎉 নতুন বন্ধু যুক্ত হয়েছেন! এখন Messenger-এ চ্যাট করতে পারবেন।'
            : '🎉 You have a new friend! Messenger chat is now open.'
        );
        messaging().loadConversations().catch(() => {});
      }
    };
    // Cross-device sync: read / read-all / deleted / updated apply
    // idempotently, so echoes of this tab's optimistic actions are
    // no-ops. Unknown payload fields are ignored defensively.
    const onNotificationSync = (apply) => (payload) => {
      useMemberStore.getState()[apply](payload || {});
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
    };
    const onNotificationRead = onNotificationSync('applyNotificationRead');
    const onNotificationUnread = onNotificationSync('applyNotificationUnread');
    const onNotificationCleared = onNotificationSync('applyNotificationsCleared');
    const onNotificationReadAll = onNotificationSync('applyNotificationsReadAll');
    const onNotificationDeleted = onNotificationSync('applyNotificationDeleted');
    const onNotificationUpdated = (payload) => {
      const { needsActorRefresh } =
        useMemberStore.getState().applyNotificationUpdated(payload);
      if (needsActorRefresh) scheduleNotificationRefresh();
      queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
    };
    // Patch the single conversation from the payload; the store
    // refetches only that conversation's detail if it is unknown.
    // (Previously this reloaded the whole inbox on every message.)
    const onConversationUpdated = (payload) =>
      messaging().applyConversationUpdated(payload || {});

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('auth:revoked', onAuthRevoked);
    socket.on('connect_error', onConnectError);
    socket.on('presence:update', onPresence);
    socket.on('presence:snapshot', onPresenceSnapshot);
    socket.on('typing:update', onTyping);
    socket.on('message:new', onMessageNew);
    socket.on('message:updated', onMessageUpdated);
    socket.on('message:deleted', onMessageDeleted);
    socket.on('message:reaction', onMessageReaction);
    socket.on('message:receipt', onMessageReceipt);
    socket.on('group:added', onGroupAdded);
    socket.on('group:updated', onGroupUpdated);
    socket.on('group:members_added', onGroupMembersAdded);
    socket.on('group:member_removed', onGroupMemberRemoved);
    socket.on('notification:new', onNotification);
    socket.on('notification:read', onNotificationRead);
    socket.on('notification:unread', onNotificationUnread);
    socket.on('notification:cleared', onNotificationCleared);
    socket.on('notification:read-all', onNotificationReadAll);
    socket.on('notification:deleted', onNotificationDeleted);
    socket.on('notification:updated', onNotificationUpdated);
    socket.on('conversation:updated', onConversationUpdated);
    if (socket.connected) onConnect();

    // Initial badge/conversation data + polling fallback while offline.
    // Polling merge-refreshes the current tab instead of resetting
    // the list, so loaded pages and the active filter survive.
    useMemberStore.getState().loadNotifications().catch(() => {});
    const poll = setInterval(() => {
      if (!getSocket().connected) {
        useMemberStore.getState().refreshNotifications().catch(() => {});
        if (useMessagingStore.getState().conversations.length) {
          useMessagingStore.getState().loadConversations().catch(() => {});
        }
        queryClient.invalidateQueries({ queryKey: queryKeys.notifications });
        queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
      }
    }, 45000);

    return () => {
      clearInterval(poll);
      clearInterval(heartbeat);
      if (notificationRefreshTimer) clearTimeout(notificationRefreshTimer);
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('auth:revoked', onAuthRevoked);
      socket.off('connect_error', onConnectError);
      socket.off('presence:update', onPresence);
      socket.off('presence:snapshot', onPresenceSnapshot);
      socket.off('typing:update', onTyping);
      socket.off('message:new', onMessageNew);
      socket.off('message:updated', onMessageUpdated);
      socket.off('message:deleted', onMessageDeleted);
      socket.off('message:reaction', onMessageReaction);
      socket.off('message:receipt', onMessageReceipt);
      socket.off('group:added', onGroupAdded);
      socket.off('group:updated', onGroupUpdated);
      socket.off('group:members_added', onGroupMembersAdded);
      socket.off('group:member_removed', onGroupMemberRemoved);
      socket.off('notification:new', onNotification);
      socket.off('notification:read', onNotificationRead);
      socket.off('notification:unread', onNotificationUnread);
      socket.off('notification:cleared', onNotificationCleared);
      socket.off('notification:read-all', onNotificationReadAll);
      socket.off('notification:deleted', onNotificationDeleted);
      socket.off('notification:updated', onNotificationUpdated);
      socket.off('conversation:updated', onConversationUpdated);
    };
  }, [userId]);

  return null;
}

export function AppProviders({ children }) {
  const initUi = useUiStore((s) => s.initUi);
  const theme = useUiStore((s) => s.theme);

  useEffect(() => {
    initUi();
  }, [initUi]);

  return (
    <HelmetProvider>
      <QueryClientProvider client={queryClient}>
        <ErrorBoundary>
          <SessionBootstrap />
          <InAppBrowserBanner />
          {children}
          <Toaster
            position="top-right"
            theme={theme}
            richColors
            closeButton
            toastOptions={{
              className: 'font-sans',
            }}
          />
        </ErrorBoundary>
      </QueryClientProvider>
    </HelmetProvider>
  );
}
