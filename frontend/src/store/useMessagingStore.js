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
  const state = useMessagingStore.getState?.() || {};
  // Live presence wins over a stale list payload.
  const onlineIds = state.onlineUserIds || [];
  if (incoming.participant && onlineIds.includes(String(incoming.participant.id))) {
    incoming = { ...incoming, participant: { ...incoming.participant, online: true } };
  }
  // A socket-applied preview newer than the list payload must not regress.
  const existingAt = existing.lastMessageAt ? new Date(existing.lastMessageAt).getTime() : 0;
  const incomingAt = incoming.lastMessageAt ? new Date(incoming.lastMessageAt).getTime() : 0;
  const keepExistingPreview = existingAt > incomingAt;
  return {
    ...existing,
    ...incoming,
    // Thinner payloads leave these undefined; never wipe known values
    // (an only-admins restriction or the viewer's group role).
    onlyAdminsCanSend: incoming.onlyAdminsCanSend ?? existing.onlyAdminsCanSend,
    myRole: incoming.myRole ?? existing.myRole,
    viewerRole: incoming.viewerRole ?? existing.viewerRole,
    canSend: incoming.canSend ?? existing.canSend,
    isGroupAdmin: incoming.isGroupAdmin ?? existing.isGroupAdmin,
    participant: incoming.participant || existing.participant,
    members: incoming.members?.length ? incoming.members : existing.members,
    messages: existing.messages?.length ? existing.messages : incoming.messages,
    // The open chat is being read: a list payload fetched before the
    // mark-read landed must not resurrect its unread badge.
    unreadCount:
      state.activeConversationId === existing.id ? 0 : incoming.unreadCount,
    // Captured at open time; refetches must not erase the divider.
    initialUnreadCount:
      existing.initialUnreadCount ?? incoming.initialUnreadCount ?? 0,
    initialUnreadAnchorId: existing.initialUnreadAnchorId ?? null,
    typing: existing.typing,
    typingUserName: existing.typingUserName || '',
    typingUsers: existing.typingUsers || [],
    ...(keepExistingPreview
      ? {
          lastMessagePreview: existing.lastMessagePreview,
          lastMessageAt: existing.lastMessageAt,
        }
      : {}),
  };
}

function previewForMessage(message) {
  if (!message) return '';
  if (message.deletedForAll) return 'This message was deleted';
  return (message.content || `[${message.type || 'message'}]`).slice(0, 140);
}

/** Apply an edit to one conversation: bubble, reply quotes, preview. */
function withEditedMessage(conversation, messageId, content) {
  const messages = (conversation.messages || []).map((m) => {
    if (m.id === messageId) return { ...m, content, edited: true };
    if (m.replyTo?.id === messageId) {
      return { ...m, replyTo: { ...m.replyTo, content } };
    }
    return m;
  });
  const isLast = messages[messages.length - 1]?.id === messageId;
  return {
    ...conversation,
    messages,
    ...(isLast ? { lastMessagePreview: content.slice(0, 140) } : {}),
  };
}

/** Apply a delete to one conversation: bubble, reply quotes, preview. */
function withDeletedMessage(conversation, messageId, forEveryone) {
  const before = conversation.messages || [];
  const wasLast = before[before.length - 1]?.id === messageId;
  let messages = forEveryone
    ? before.map((m) =>
        m.id === messageId
          ? { ...m, content: '', deletedForAll: true, attachment: null }
          : m
      )
    : before.filter((m) => m.id !== messageId);
  // Quotes of a deleted message must not keep showing its old text.
  messages = messages.map((m) =>
    m.replyTo?.id === messageId
      ? {
          ...m,
          replyTo: { ...m.replyTo, content: 'This message was deleted', deletedForAll: true },
        }
      : m
  );
  if (!wasLast) return { ...conversation, messages };
  if (forEveryone) {
    return { ...conversation, messages, lastMessagePreview: 'This message was deleted' };
  }
  // Deleted only for me: preview falls back to the previous message.
  const previous = messages[messages.length - 1];
  return {
    ...conversation,
    messages,
    lastMessagePreview: previewForMessage(previous),
    lastMessageAt: previous?.createdAt || conversation.lastMessageAt,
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
  // Latest live presence per user id ({ online, lastSeen }), fed by
  // presence:update/snapshot; profile hero reads this over the
  // (possibly stale) profile payload.
  presenceById: {},
  // Messages deleted "for me" this session, so a refetch cannot
  // resurrect them from a locally-preserved copy.
  hiddenMessageIds: [],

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
      conversations: state.conversations.map((c) => {
        if (c.id !== conversationId) return c;
        // Keep local-only bubbles (sending/failed — the failed one is
        // the user's retry handle) that the server page cannot have.
        const serverIds = new Set(items.map((m) => m.id));
        const localOnly = (c.messages || []).filter(
          (m) =>
            !serverIds.has(m.id) &&
            !state.hiddenMessageIds.includes(m.id) &&
            (m.status === 'sending' || m.status === 'failed' ||
              String(m.id).startsWith('temp-'))
        );
        const messages = [...items, ...localOnly].sort(
          (a, b) => new Date(a.createdAt) - new Date(b.createdAt)
        );
        // Anchor the unread divider to a message id once, so messages
        // arriving while the chat is open do not move it.
        const initialUnreadCount = c.initialUnreadCount ?? c.unreadCount ?? 0;
        const anchor =
          c.initialUnreadAnchorId ||
          (initialUnreadCount > 0 && items.length
            ? items[Math.max(0, items.length - initialUnreadCount)]?.id || null
            : null);
        return {
          ...c,
          messages,
          initialUnreadCount,
          initialUnreadAnchorId: anchor,
          hasMoreMessages: Boolean(data.hasMore),
          nextCursor: data.nextCursor || items[0]?.createdAt || null,
        };
      }),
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
          messages: [
            ...older.filter(
              (m) => !known.has(m.id) && !state.hiddenMessageIds.includes(m.id)
            ),
            ...c.messages,
          ],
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
      conversations: state.conversations.map((c) => {
        if (c.id !== id) return c;
        // Capture the unread count BEFORE zeroing it, or the "New
        // messages" divider can never be placed. Re-activating the
        // already-open chat (dock focus clicks) keeps the capture.
        const alreadyOpen = previousId === id;
        return {
          ...c,
          unreadCount: 0,
          initialUnreadCount: alreadyOpen
            ? c.initialUnreadCount ?? 0
            : c.unreadCount || 0,
          initialUnreadAnchorId: alreadyOpen ? c.initialUnreadAnchorId ?? null : null,
        };
      }),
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

  sendMessage: async (conversationId, { content, type = 'text', replyTo = null, replyToMessage = null, attachmentId = null, retryOf = null }) => {
    const tempId = retryOf || `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    if (type === 'text') {
      // Resolve the quoted message locally so the optimistic bubble
      // (and a failed one kept for retry) shows a real quote, not a
      // blank box. Callers may pass the full object or just its id.
      const quoted =
        replyToMessage ||
        (replyTo
          ? get()
              .conversations.find((c) => c.id === conversationId)
              ?.messages?.find((m) => m.id === replyTo)
          : null);
      const optimistic = {
        id: tempId, conversationId, senderId: get().currentUserId,
        senderName: get().currentUserName, type, content: content || '',
        createdAt: new Date().toISOString(), status: 'sending', isMine: true,
        reactions: [],
        replyTo: replyTo
          ? {
              id: replyTo,
              senderName: quoted?.senderName || '',
              content: quoted?.deletedForAll
                ? 'This message was deleted'
                : quoted?.content || (quoted ? `[${quoted.type || 'message'}]` : ''),
            }
          : null,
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
      replyTo: message.replyTo?.id || null,
      replyToMessage: message.replyTo || null,
      retryOf: message.id,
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
    const updated = await messagesApi.edit(messageId, newContent, get().currentUserId);
    const content = updated?.content ?? newContent;
    set((state) => ({
      conversations: state.conversations.map((c) =>
        c.id === conversationId ? withEditedMessage(c, messageId, content) : c
      ),
    }));
    return updated;
  },

  deleteMessage: async (conversationId, messageId, { forEveryone = false } = {}) => {
    await messagesApi.remove(messageId, { forEveryone });
    set((state) => ({
      hiddenMessageIds: forEveryone
        ? state.hiddenMessageIds
        : [...new Set([...state.hiddenMessageIds, messageId])],
      conversations: state.conversations.map((c) =>
        c.id === conversationId ? withDeletedMessage(c, messageId, forEveryone) : c
      ),
    }));
  },

  /** In-chat search: server route when available, loaded messages as
   *  the fallback (route may 404 until the backend ships it). */
  searchMessages: async (conversationId, query) => {
    const q = (query || '').trim();
    if (!q) return { items: [], source: 'loaded' };
    const loaded = (
      get().conversations.find((c) => c.id === conversationId)?.messages || []
    ).filter(
      (m) =>
        !m.deletedForAll &&
        (m.content || '').toLowerCase().includes(q.toLowerCase())
    );
    try {
      const items = await conversationsApi.searchMessages(
        conversationId,
        q,
        get().currentUserId
      );
      // Union with loaded hits in case the server page is capped.
      const seen = new Set(items.map((m) => m.id));
      return {
        items: [...items, ...loaded.filter((m) => !seen.has(m.id))].sort(
          (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
        ),
        source: 'server',
      };
    } catch {
      return { items: [...loaded].reverse(), source: 'loaded' };
    }
  },

  /** Forward into another conversation and reflect it there locally. */
  forwardMessage: async (conversationId, message, targetConversationId) => {
    const forwarded = await conversationsApi.forwardMessage(
      conversationId,
      message.id,
      targetConversationId,
      get().currentUserId
    );
    set((state) => {
      const target = state.conversations.find((c) => c.id === targetConversationId);
      if (!target) return state;
      const rest = state.conversations.filter((c) => c.id !== targetConversationId);
      const next = {
        ...target,
        messages:
          forwarded && !target.messages.some((m) => m.id === forwarded.id)
            ? [...target.messages, { ...forwarded, forwarded: true }]
            : target.messages,
        lastMessagePreview: previewForMessage(forwarded || message),
        lastMessageAt: forwarded?.createdAt || new Date().toISOString(),
      };
      return { conversations: [next, ...rest] };
    });
    return forwarded;
  },

  /** Promote/demote a group member (admin-only UI; backend enforces). */
  setGroupMemberRole: async (conversationId, userId, role) => {
    const previous = get()
      .conversations.find((c) => c.id === conversationId)
      ?.members?.find((m) => String(m.id) === String(userId))?.role;
    const applyRole = (nextRole) =>
      set((state) => ({
        conversations: state.conversations.map((c) =>
          c.id === conversationId
            ? {
                ...c,
                members: (c.members || []).map((m) =>
                  String(m.id) === String(userId) ? { ...m, role: nextRole } : m
                ),
              }
            : c
        ),
      }));
    applyRole(role); // optimistic
    try {
      const result = await conversationsApi.updateMemberRole(
        conversationId,
        userId,
        role
      );
      const confirmed =
        result?.member?.role || result?.participant?.role || result?.role || role;
      applyRole(confirmed);
      return result;
    } catch (error) {
      if (previous) applyRole(previous); // rollback
      throw error;
    }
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

  updateGroupPhoto: async (conversationId, file) => {
    const group = await groupsApi.updatePhoto(
      conversationId,
      file,
      get().currentUserId
    );
    if (group?.id) {
      set((state) => ({
        conversations: state.conversations.map((c) =>
          c.id === conversationId ? mergeConversation(c, group) : c
        ),
      }));
    } else {
      await get().loadConversationDetail(conversationId).catch(() => {});
    }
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
      drafts: {},
      hiddenMessageIds: [],
      storage: null,
      storageProviders: [],
      error: null,
      onlineUserIds: [],
      presenceById: {},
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
      presenceById: {
        ...state.presenceById,
        ...Object.fromEntries(ids.map((id) => [id, { online: true, lastSeen: state.presenceById[id]?.lastSeen || null }])),
      },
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
      presenceById: {
        ...state.presenceById,
        [String(userId)]: {
          online: Boolean(online),
          lastSeen: online
            ? state.presenceById[String(userId)]?.lastSeen || null
            : lastSeen || new Date().toISOString(),
        },
      },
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
      conversations: state.conversations.map((c) => {
        if (c.id !== conversationId) return c;
        // Track every typer: in a group, one person stopping must not
        // clear another's indicator, and the name shown is theirs.
        // Fall back to the member list if the payload carries no name.
        const resolvedName =
          userName ||
          (c.members || []).find((m) => String(m.id) === String(userId))?.fullName ||
          (String(c.participant?.id) === String(userId)
            ? c.participant?.fullName
            : '') ||
          '';
        const others = (c.typingUsers || []).filter(
          (t) => String(t.userId) !== String(userId)
        );
        const typingUsers = typing
          ? [...others, { userId: String(userId), userName: resolvedName }]
          : others;
        return {
          ...c,
          typingUsers,
          typing: typingUsers.length > 0,
          typingUserName: typingUsers
            .map((t) => t.userName)
            .filter(Boolean)
            .join(', '),
        };
      }),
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
    if (!get().conversations.some((c) => c.id === message.conversationId)) {
      // Unknown chat (e.g. first message from a new friend): fetch
      // just that conversation, never the whole inbox.
      get()
        .loadConversationDetail(message.conversationId)
        .then(() => {
          if (get().activeConversationId === message.conversationId) {
            return get().loadMessages(message.conversationId);
          }
          return undefined;
        })
        .catch(() => {});
      return;
    }
    set((state) => {
      const target = state.conversations.find(
        (c) => c.id === message.conversationId
      );
      const rest = state.conversations.filter(
        (c) => c.id !== message.conversationId
      );
      const isActive = state.activeConversationId === target.id;
      const alreadyKnown = target.messages.some((m) => m.id === message.id);
      const typingUsers = (target.typingUsers || []).filter(
        (t) => String(t.userId) !== String(message.senderId)
      );
      const next = {
        ...target,
        messages: alreadyKnown ? target.messages : [...target.messages, message],
        unreadCount:
          isActive || alreadyKnown || message.senderId === state.currentUserId
            ? target.unreadCount
            : target.unreadCount + 1,
        lastMessagePreview: previewForMessage(message),
        lastMessageAt: message.createdAt,
        typingUsers,
        typing: typingUsers.length > 0,
        typingUserName: typingUsers.map((t) => t.userName).filter(Boolean).join(', '),
      };
      // Most recent activity first (sidebar re-sorts pinned on top).
      return { conversations: [next, ...rest] };
    });
  },

  /**
   * conversation:updated — patch the one known conversation in place;
   * refetch only that conversation's detail when it is unknown.
   * Payload: { conversationId, lastMessagePreview?, lastMessageAt?,
   * senderId?, name?, announcement?, unreadCount?, userId?+role? }
   * (a nested raw conversation/group object is also accepted).
   */
  applyConversationUpdated: (payload = {}) => {
    const nested = payload.conversation || payload.group || null;
    const conversationId = String(
      payload.conversationId || payload.groupId || nested?._id || nested?.id || ''
    );
    if (!conversationId) {
      // No id to patch or fetch: only then fall back to the list.
      get().loadConversations().catch(() => {});
      return;
    }
    const existing = get().conversations.find((c) => c.id === conversationId);
    if (!existing) {
      get().loadConversationDetail(conversationId).catch(() => {});
      return;
    }
    const source = { ...(nested || {}), ...payload };
    set((state) => {
      const target = state.conversations.find((c) => c.id === conversationId);
      if (!target) return state;
      const patch = {};
      for (const key of [
        'name', 'description', 'announcement', 'avatarUrl',
        'onlyAdminsCanSend', 'inviteEnabled', 'myRole', 'viewerRole',
        'canSend', 'isGroupAdmin', 'lastMessagePreview',
        'lastMessageAt', 'isPinned', 'isMuted', 'isArchived',
      ]) {
        if (source[key] !== undefined) patch[key] = source[key];
      }
      const isActive = state.activeConversationId === conversationId;
      if (source.unreadCount !== undefined) {
        patch.unreadCount = isActive ? 0 : source.unreadCount;
      } else if (
        source.senderId &&
        String(source.senderId) !== String(state.currentUserId) &&
        !isActive &&
        source.lastMessageAt &&
        // message:new already counted it if it set the same timestamp;
        // participants outside the room only get this event, so a new
        // timestamp here is exactly one unread message.
        String(target.lastMessageAt || '') !== String(source.lastMessageAt)
      ) {
        patch.unreadCount = (target.unreadCount || 0) + 1;
      }
      // Member role change carried on the same event.
      let members = target.members;
      const roleUserId = source.userId || source.memberId;
      if (roleUserId && (source.role === 'admin' || source.role === 'member' || source.role === 'owner')) {
        members = (target.members || []).map((m) =>
          String(m.id) === String(roleUserId) ? { ...m, role: source.role } : m
        );
        if (String(roleUserId) === String(state.currentUserId)) {
          patch.myRole = source.role;
          patch.viewerRole = source.role;
        }
      }
      const next = { ...target, ...patch, members };
      const rest = state.conversations.filter((c) => c.id !== conversationId);
      const activityChanged =
        patch.lastMessageAt &&
        String(patch.lastMessageAt) !== String(target.lastMessageAt || '');
      return {
        conversations: activityChanged ? [next, ...rest] : state.conversations.map(
          (c) => (c.id === conversationId ? next : c)
        ),
      };
    });
  },

  /** group:* events — same rule: patch/refetch the single group. */
  applyGroupEvent: (event, payload = {}) => {
    const conversationId = String(
      payload.conversationId || payload.groupId || payload.group?._id || payload.group?.id || ''
    );
    if (!conversationId) {
      get().loadConversations().catch(() => {});
      return;
    }
    if (
      event === 'group:member_removed' &&
      String(payload.userId || '') === String(get().currentUserId)
    ) {
      set((state) => ({
        conversations: state.conversations.filter((c) => c.id !== conversationId),
        activeConversationId:
          state.activeConversationId === conversationId
            ? null
            : state.activeConversationId,
      }));
      return;
    }
    const known = get().conversations.some((c) => c.id === conversationId);
    if (known && payload.group) {
      get().applyConversationUpdated({ ...payload, conversationId });
      // Membership may have changed with it; refresh just this group
      // when the event is about members, not plain settings.
      if (event !== 'group:updated') {
        get().loadConversationDetail(conversationId).catch(() => {});
      }
      return;
    }
    // Unknown group, or membership changed: one detail fetch.
    get().loadConversationDetail(conversationId).catch(() => {});
  },

  applyMessageUpdated: (message) => {
    if (!message) return;
    set((state) => ({
      conversations: state.conversations.map((c) =>
        // Scope to the message's conversation when known; the preview
        // and reply quotes update with the bubble.
        !message.conversationId || c.id === message.conversationId
          ? withEditedMessage(c, message.id, message.content)
          : c
      ),
    }));
  },

  applyMessageDeleted: ({ conversationId, messageId, forEveryone }) => {
    set((state) => ({
      hiddenMessageIds: forEveryone
        ? state.hiddenMessageIds
        : [...new Set([...state.hiddenMessageIds, messageId])],
      conversations: state.conversations.map((c) =>
        c.id === conversationId
          ? withDeletedMessage(c, messageId, forEveryone)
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
