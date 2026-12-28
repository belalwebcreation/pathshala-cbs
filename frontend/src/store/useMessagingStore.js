import { create } from 'zustand';
import {
  conversationsApi,
  groupsApi,
  messagesApi,
  storageApi,
  usersApi,
} from '@/services/api';
import { getSocket } from '@/services/socketClient';
import { useAuthStore } from '@/store/useAuthStore';

/**
 * Messaging + storage state backed by /api/v1/conversations,
 * /messages, /groups and /storage (Phase 12), with Socket.IO events
 * applied through applySocket* helpers (wired in AppProviders).
 * Conversation list payloads carry no participant details, so private
 * conversation names are resolved from the conversation detail endpoint.
 */
let loadConversationsInFlight = null;
const FLAG_FIELDS = { isPinned: 'isPinned', isMuted: 'isMuted', isArchived: 'isArchived' };

function mergeConversation(existing, incoming) {
  if (!existing) return incoming;
  // Live presence wins over a stale list payload.
  const onlineIds = useMessagingStore.getState?.().onlineUserIds || [];
  if (incoming.participant && onlineIds.includes(String(incoming.participant.id))) {
    incoming = { ...incoming, participant: { ...incoming.participant, online: true } };
  }
  return {
    ...existing,
    ...incoming,
    participant: incoming.participant || existing.participant,
    members: incoming.members?.length ? incoming.members : existing.members,
    messages: existing.messages?.length ? existing.messages : incoming.messages,
    typing: existing.typing,
  };
}

export const useMessagingStore = create((set, get) => ({
  currentUserId: useAuthStore.getState().user?.id || '',
  currentUserName: useAuthStore.getState().user?.fullName || '',
  conversations: [],
  activeConversationId: null,
  storage: null,
  storageProviders: [],
  privacyPrefs: {
    showOnlineStatus: true,
    showLastSeen: true,
    readReceipts: true,
  },
  isLoading: false,
  error: null,
  socketConnected: false,
  onlineUserIds: [],

  setSocketConnected: (socketConnected) => set({ socketConnected }),

  loadConversations: async () => {
    if (loadConversationsInFlight) return loadConversationsInFlight;
    loadConversationsInFlight = (async () => {
    set({ isLoading: true, error: null });
    try {
      const { items } = await conversationsApi.list(
        { page: 1, limit: 50 },
        get().currentUserId
      );
      set((state) => ({
        conversations: items.map((incoming) =>
          mergeConversation(
            state.conversations.find((c) => c.id === incoming.id),
            incoming
          )
        ),
        isLoading: false,
      }));
      // Resolve participant names for private chats (list payload lacks them).
      const unresolved = items.filter((c) => c.type === 'private' && !c.participant);
      await Promise.allSettled(unresolved.map((c) => get().loadConversationDetail(c.id)));
      return get().conversations;
    } catch (error) {
      set({ isLoading: false, error });
      throw error;
    } finally {
      loadConversationsInFlight = null;
    }
    })();
    return loadConversationsInFlight;
  },

  loadConversationDetail: async (conversationId) => {
    const detail = await conversationsApi.detail(conversationId, get().currentUserId);
    set((state) => ({
      conversations: state.conversations.some((c) => c.id === detail.id)
        ? state.conversations.map((c) =>
            c.id === detail.id ? mergeConversation(c, detail) : c
          )
        : [detail, ...state.conversations],
    }));
    return detail;
  },

  loadMessages: async (conversationId) => {
    const data = await conversationsApi.listMessages(
      conversationId,
      { page: 1, limit: 30 },
      get().currentUserId
    );
    const items = data.items || data;
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === conversationId
          ? { ...c, messages: items, hasMoreMessages: Boolean(data.hasMore), nextCursor: data.nextCursor || items[0]?.createdAt || null }
          : c
      ),
    }));
    const last = items[items.length - 1];
    if (last && last.senderId !== get().currentUserId) {
      messagesApi.markRead(last.id).catch(() => {});
    }
    return items;
  },

  loadOlderMessages: async (conversationId) => {
    const conv = get().conversations.find((c) => c.id === conversationId);
    const before = conv?.nextCursor || conv?.messages?.[0]?.createdAt;
    if (!before || conv?.hasMoreMessages === false) return [];
    const data = await conversationsApi.listMessages(
      conversationId, { limit: 30, before }, get().currentUserId
    );
    const older = data.items || [];
    set((state) => ({
      conversations: state.conversations.map((c) => {
        if (c.id !== conversationId) return c;
        const known = new Set(c.messages.map((m) => m.id));
        return {
          ...c,
          messages: [...older.filter((m) => !known.has(m.id)), ...c.messages],
          hasMoreMessages: Boolean(data.hasMore),
          nextCursor: data.nextCursor || older[0]?.createdAt || c.nextCursor,
        };
      }),
    }));
    return older;
  },

  drafts: {},
  setDraft: (conversationId, text) =>
    set((state) => ({ drafts: { ...state.drafts, [conversationId]: text } })),

  setActiveConversation: (id) => {
    const previousId = get().activeConversationId;
    const socket = getSocket();
    if (previousId && previousId !== id && socket.connected) {
      socket.emit('conversation:leave', previousId);
    }
    set((state) => ({
      activeConversationId: id,
      conversations: state.conversations.map((c) =>
        c.id === id ? { ...c, unreadCount: 0 } : c
      ),
    }));
    if (id) {
      if (socket.connected) socket.emit('conversation:join', id);
      get().loadMessages(id).catch(() => {});
    }
  },

  startDirectConversation: async (recipientId) => {
    const conversation = await conversationsApi.createDirect(
      recipientId,
      get().currentUserId
    );
    set((state) => ({
      conversations: state.conversations.some((c) => c.id === conversation.id)
        ? state.conversations
        : [conversation, ...state.conversations],
    }));
    await get().loadConversationDetail(conversation.id).catch(() => {});
    get().setActiveConversation(conversation.id);
    return conversation;
  },

  sendMessage: async (conversationId, { content, type = 'text', replyTo = null, attachmentId = null, retryOf = null }) => {
    const tempId = retryOf || `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    if (type === 'text') {
      const optimistic = {
        id: tempId, conversationId, senderId: get().currentUserId,
        senderName: get().currentUserName, type, content: content || '',
        createdAt: new Date().toISOString(), status: 'sending', isMine: true,
        reactions: [], replyTo: replyTo ? { id: replyTo, senderName: '', content: '' } : null,
        attachment: null, deletedForAll: false, edited: false,
      };
      set((state) => ({
        conversations: state.conversations.map((c) =>
          c.id === conversationId
            ? { ...c, messages: [...c.messages.filter((m) => m.id !== tempId), optimistic] }
            : c
        ),
      }));
    }
    let message;
    try {
      message = await conversationsApi.sendMessage(
      conversationId,
      {
        type,
        content: content || '',
        ...(replyTo ? { replyToMessageId: replyTo } : {}),
        ...(attachmentId ? { attachmentId } : {}),
      },
      get().currentUserId
    );
    } catch (error) {
      if (type === 'text') {
        set((state) => ({
          conversations: state.conversations.map((c) =>
            c.id === conversationId
              ? { ...c, messages: c.messages.map((m) => (m.id === tempId ? { ...m, status: 'failed' } : m)) }
              : c
          ),
        }));
      }
      throw error;
    }
    const withSender = { ...message, senderName: message.senderName || get().currentUserName, isMine: true };
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              messages: c.messages.some((m) => m.id === withSender.id)
                ? c.messages.filter((m) => m.id !== tempId)
                : [...c.messages.filter((m) => m.id !== tempId), withSender],
              lastMessagePreview: (content || `[${type}]`).slice(0, 140),
              lastMessageAt: withSender.createdAt,
            }
          : c
      ),
    }));
    return withSender;
  },

  retryMessage: async (conversationId, message) =>
    get().sendMessage(conversationId, {
      content: message.content, type: 'text',
      replyTo: message.replyTo?.id || null, retryOf: message.id,
    }),

  /** Upload media to the sender's Drive, then send it as a message. */
  sendMediaMessage: async (conversationId, file, type, caption = '', opts = {}) => {
    const { attachmentId } = await storageApi.directUpload(file, conversationId, opts);
    return get().sendMessage(conversationId, {
      content: caption,
      type,
      attachmentId,
    });
  },

  editMessage: async (conversationId, messageId, newContent) => {
    await messagesApi.edit(messageId, newContent, get().currentUserId);
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              messages: c.messages.map((m) =>
                m.id === messageId ? { ...m, content: newContent, edited: true } : m
              ),
            }
          : c
      ),
    }));
  },

  deleteMessage: async (conversationId, messageId, { forEveryone = false } = {}) => {
    await messagesApi.remove(messageId, { forEveryone });
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              messages: forEveryone
                ? c.messages.map((m) => (m.id === messageId
                    ? { ...m, content: '', deletedForAll: true, attachment: null }
                    : m))
                : c.messages.filter((m) => m.id !== messageId),
              lastMessagePreview: c.messages[c.messages.length - 1]?.id === messageId && forEveryone
                ? 'This message was deleted' : c.lastMessagePreview,
            }
          : c
      ),
    }));
  },

  toggleMessageReaction: async (conversationId, messageId, emoji) => {
    const me = get().currentUserId;
    const apply = (applied) =>
      set((state) => ({
        conversations: state.conversations.map((c) =>
          c.id !== conversationId ? c : {
            ...c,
            messages: c.messages.map((m) => {
              if (m.id !== messageId) return m;
              const others = (m.reactions || []).filter((r) => String(r.by) !== String(me));
              return { ...m, reactions: applied ? [...others, { emoji: applied, by: me }] : others };
            }),
          }
        ),
      }));
    const conv = get().conversations.find((c) => c.id === conversationId);
    const prev = conv?.messages.find((m) => m.id === messageId)?.reactions
      ?.find((r) => String(r.by) === String(me))?.emoji || null;
    apply(prev === emoji ? null : emoji); // optimistic
    try {
      const { emoji: applied } = await messagesApi.toggleReaction(messageId, emoji);
      apply(applied);
      return applied;
    } catch (err) {
      apply(prev); // rollback
      throw err;
    }
  },

  toggleConversationFlag: async (conversationId, flag) => {
    const field = FLAG_FIELDS[flag];
    if (!field) return null;
    const conversation = get().conversations.find((c) => c.id === conversationId);
    const next = !conversation?.[field];
    await conversationsApi.updateFlags(conversationId, { [field]: next });
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === conversationId ? { ...c, [field]: next } : c
      ),
    }));
    return next;
  },

  createGroup: async ({ name, description, memberList }) => {
    const memberIds = (memberList || []).map((m) => m.id).filter(Boolean);
    const group = await groupsApi.create(
      { name, description: description || '', memberIds },
      get().currentUserId
    );
    set((state) => ({
      conversations: [group, ...state.conversations],
      activeConversationId: group.id,
    }));
    await get().loadConversationDetail(group.id).catch(() => {});
    return group;
  },

  updateGroupInfo: async (conversationId, patch) => {
    const allowed = {};
    for (const key of ['name', 'description', 'announcement', 'onlyAdminsCanSend', 'inviteEnabled']) {
      if (patch[key] !== undefined) allowed[key] = patch[key];
    }
    const group = await groupsApi.update(conversationId, allowed, get().currentUserId);
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === conversationId ? mergeConversation(c, group) : c
      ),
    }));
    return group;
  },

  addGroupMembers: async (conversationId, memberIds) => {
    const result = await groupsApi.addMembers(conversationId, memberIds);
    await get().loadConversationDetail(conversationId).catch(() => {});
    return result;
  },

  removeGroupMember: async (conversationId, userId) => {
    const result = await groupsApi.removeMember(conversationId, userId);
    await get().loadConversationDetail(conversationId).catch(() => {});
    return result;
  },

  loadStorage: async () => {
    // Never show a previous account's Drive status: clear first, and
    // clear again on error instead of keeping stale connected state.
    set({ storage: null });
    try {
      const [status, providers] = await Promise.all([
        storageApi.googleStatus(),
        storageApi.providers().catch(() => []),
      ]);
      set({ storage: status, storageProviders: providers });
      return status;
    } catch (error) {
      set({ storage: null, storageProviders: [] });
      throw error;
    }
  },

  /** Wipe all per-user messaging/storage state on logout or account switch. */
  resetForUser: (userId = '', userName = '') =>
    set({
      currentUserId: userId,
      currentUserName: userName,
      conversations: [],
      activeConversationId: null,
      storage: null,
      storageProviders: [],
      error: null,
      onlineUserIds: [],
    }),

  connectStorage: async () => {
    const { url } = await storageApi.googleConnectUrl();
    if (url) window.location.assign(url);
    return url;
  },

  disconnectStorage: async () => {
    await storageApi.googleDisconnect();
    return get().loadStorage();
  },

  updateStoragePreview: (patch) => {
    // Local-only UI toggles (auto-backup/fallback have no backend field).
    set((state) => ({ storage: state.storage ? { ...state.storage, ...patch } : state.storage }));
  },

  loadPrivacyPrefs: async () => {
    const me = useAuthStore.getState().user;
    if (me?.privacy) {
      const { showOnlineStatus, showLastSeen, readReceipts } = me.privacy;
      set({
        privacyPrefs: {
          showOnlineStatus: showOnlineStatus !== false,
          showLastSeen: showLastSeen !== false,
          readReceipts: readReceipts !== false,
        },
      });
    }
    return get().privacyPrefs;
  },

  updatePrivacyPrefs: async (patch) => {
    const privacy = await usersApi.updateSettings(patch);
    const me = useAuthStore.getState().user;
    if (me) useAuthStore.getState().setUser({ ...me, privacy: { ...me.privacy, ...privacy } });
    set((state) => ({ privacyPrefs: { ...state.privacyPrefs, ...patch } }));
    return privacy;
  },

  /* ---- Socket event appliers (wired in AppProviders) ---- */
  applyPresenceSnapshot: (onlineUserIds = []) => {
    const ids = onlineUserIds.map(String);
    set((state) => ({
      onlineUserIds: ids,
      conversations: state.conversations.map((c) => ({
        ...c,
        participant: c.participant
          ? { ...c.participant, online: ids.includes(String(c.participant.id)) }
          : c.participant,
        members: (c.members || []).map((m) => ({ ...m, online: ids.includes(String(m.id)) })),
      })),
    }));
  },

  applyPresence: ({ userId, online, lastSeen }) => {
    set((state) => ({
      onlineUserIds: online
        ? [...new Set([...state.onlineUserIds, String(userId)])]
        : state.onlineUserIds.filter((id) => id !== String(userId)),
      conversations: state.conversations.map((c) => ({
        ...c,
        participant:
          c.participant && String(c.participant.id) === String(userId)
            ? { ...c.participant, online, lastSeen: online ? c.participant.lastSeen : lastSeen || new Date().toISOString() }
            : c.participant,
        members: (c.members || []).map((m) =>
          String(m.id) === String(userId) ? { ...m, online, lastSeen: online ? m.lastSeen : lastSeen || new Date().toISOString() } : m
        ),
      })),
    }));
  },

  applyTyping: ({ conversationId, userId, userName, typing }) => {
    if (String(userId) === String(get().currentUserId)) return;
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === conversationId
          ? { ...c, typing, typingUserName: typing ? userName || '' : '' }
          : c
      ),
    }));
  },

  applyIncomingMessage: (message) => {
    if (!message) return;
    if (message.senderId !== get().currentUserId && !String(message.id).startsWith('temp-')) {
      const socket = getSocket();
      if (socket.connected) socket.emit('message:delivered', { messageId: message.id });
      if (get().activeConversationId === message.conversationId) {
        messagesApi.markRead(message.id).catch(() => {});
      }
    }
    set((state) => {
      const exists = state.conversations.some((c) => c.id === message.conversationId);
      if (!exists) return state;
      return {
        conversations: state.conversations.map((c) => {
          if (c.id !== message.conversationId) return c;
          const isActive = state.activeConversationId === c.id;
          return {
            ...c,
            messages: c.messages.some((m) => m.id === message.id)
              ? c.messages
              : [...c.messages, message],
            unreadCount:
              isActive || message.senderId === state.currentUserId
                ? c.unreadCount
                : c.unreadCount + 1,
            lastMessagePreview: (message.content || `[${message.type}]`).slice(0, 140),
            lastMessageAt: message.createdAt,
            typing: false,
          };
        }),
      };
    });
  },

  applyMessageUpdated: (message) => {
    if (!message) return;
    set((state) => ({
      conversations: state.conversations.map((c) => ({
        ...c,
        messages: c.messages.map((m) =>
          m.id === message.id ? { ...m, content: message.content, edited: true } : m
        ),
      })),
    }));
  },

  applyMessageDeleted: ({ conversationId, messageId, forEveryone }) => {
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              messages: forEveryone
                ? c.messages.map((m) => (m.id === messageId
                    ? { ...m, content: '', deletedForAll: true, attachment: null }
                    : m))
                : c.messages.filter((m) => m.id !== messageId),
            }
          : c
      ),
    }));
  },

  applyMessageReaction: ({ messageId, userId, emoji }) => {
    set((state) => ({
      conversations: state.conversations.map((c) => ({
        ...c,
        messages: c.messages.map((m) => {
          if (m.id !== messageId) return m;
          const others = (m.reactions || []).filter((r) => String(r.by) !== String(userId));
          return { ...m, reactions: emoji ? [...others, { emoji, by: String(userId) }] : others };
        }),
      })),
    }));
  },

  applyMessageReceipt: ({ conversationId, messageId, messageIds, delivered }) => {
    const ids = new Set((messageIds?.length ? messageIds : [messageId]).map(String));
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              messages: c.messages.map((m) =>
                ids.has(String(m.id))
                  ? { ...m, status: delivered && m.status !== 'read' ? 'delivered' : 'read' }
                  : m
              ),
            }
          : c
      ),
    }));
  },
}));

useAuthStore.subscribe((state) => {
  const id = state.user?.id || '';
  const name = state.user?.fullName || '';
  const current = useMessagingStore.getState();
  if (current.currentUserId !== id || current.currentUserName !== name) {
    useMessagingStore.setState({ currentUserId: id, currentUserName: name });
  }
});

// Account switch / logout in the same browser must not leak the previous
// account's conversations or Google Drive status into the next account.
let lastAuthUserId = useAuthStore.getState().user?.id || '';
useAuthStore.subscribe((state) => {
  const nextId = state.user?.id || '';
  if (nextId !== lastAuthUserId) {
    lastAuthUserId = nextId;
    useMessagingStore.getState().resetForUser(nextId, state.user?.fullName || '');
  }
});
