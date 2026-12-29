import { useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Forward,
  Phone,
  RotateCcw,
  Search,
  Smile,
  HardDrive,
  Info,
  Send,
  ThumbsUp,
  Users,
  Video,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Avatar } from '@/components/common/Avatar';
import { ConversationSidebar } from '@/components/messaging/ConversationSidebar';
import { MessageBubble } from '@/components/messaging/MessageBubble';
import { ChatInfoDrawer } from '@/components/messaging/ChatInfoDrawer';
import { AttachmentControls } from '@/components/messaging/AttachmentControls';
import {
  composerRoleUnknown,
  isComposerBlocked,
} from '@/components/messaging/composerAccess';
import { OnlyAdminsNotice } from '@/components/messaging/OnlyAdminsNotice';
import { useMessagingStore } from '@/store/useMessagingStore';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';
import { presenceLabel } from '@/utils/presence';
import { getSocket } from '@/services/socketClient';
import {
  followBackRequiredText,
  isFollowBackRequired,
  mutualRuleText,
} from '@/utils/followGate';

export function MessagingPage() {
  const { isBangla } = useTranslation();
  const conversations = useMessagingStore((s) => s.conversations);
  const activeConversationId = useMessagingStore((s) => s.activeConversationId);
  const currentUserId = useMessagingStore((s) => s.currentUserId);
  const storage = useMessagingStore((s) => s.storage);
  const setActiveConversation = useMessagingStore((s) => s.setActiveConversation);
  const sendMessage = useMessagingStore((s) => s.sendMessage);
  const editMessage = useMessagingStore((s) => s.editMessage);
  const deleteMessage = useMessagingStore((s) => s.deleteMessage);
  const toggleMessageReaction = useMessagingStore((s) => s.toggleMessageReaction);
  const toggleConversationFlag = useMessagingStore((s) => s.toggleConversationFlag);
  const loadConversations = useMessagingStore((s) => s.loadConversations);
  const loadConversationDetail = useMessagingStore(
    (s) => s.loadConversationDetail
  );
  const [searchParams] = useSearchParams();
  const requestedConversationId = searchParams.get('conversation');
  const loadStorage = useMessagingStore((s) => s.loadStorage);
  const isLoading = useMessagingStore((s) => s.isLoading);
  const loadError = useMessagingStore((s) => s.error);
  const socketConnected = useMessagingStore((s) => s.socketConnected);
  const typingTimeoutRef = useRef(null);

  useEffect(() => {
    loadConversations().catch(() => {});
    loadStorage().catch(() => {});
  }, [loadConversations, loadStorage]);

  // Deep link from follow-back notifications: /messages?conversation=<id>
  useEffect(() => {
    if (!requestedConversationId) return undefined;
    let cancelled = false;
    (async () => {
      const list = await loadConversations().catch(() => []);
      if (cancelled) return;
      if (list.some((c) => c.id === requestedConversationId)) {
        setActiveConversation(requestedConversationId);
        setMobileChatOpen(true);
        return;
      }
      try {
        await loadConversationDetail(requestedConversationId);
        if (!cancelled) {
          setActiveConversation(requestedConversationId);
          setMobileChatOpen(true);
        }
      } catch {
        // Stale/foreign conversation link: stay on the inbox.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    requestedConversationId,
    loadConversations,
    loadConversationDetail,
    setActiveConversation,
  ]);

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [messageText, setMessageText] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [editingMessage, setEditingMessage] = useState(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [showInfo, setShowInfo] = useState(true);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [chatSearchResults, setChatSearchResults] = useState([]);
  const [chatSearchSource, setChatSearchSource] = useState('loaded');
  const [chatSearching, setChatSearching] = useState(false);
  const [highlightedMessageId, setHighlightedMessageId] = useState(null);
  const [forwardingMessage, setForwardingMessage] = useState(null);
  const [forwardQuery, setForwardQuery] = useState('');
  const [forwardBusyId, setForwardBusyId] = useState(null);
  const searchMessages = useMessagingStore((s) => s.searchMessages);
  const forwardMessage = useMessagingStore((s) => s.forwardMessage);

  const endRef = useRef(null);

  const filteredConversations = useMemo(() => {
    const q = query.trim().toLowerCase();
    return conversations
      .filter((c) => {
        if (filter === 'archived') return Boolean(c.isArchived);
        if (c.isArchived) return false;
        if (filter === 'unread' && !(c.unreadCount > 0)) return false;
        if (filter === 'groups' && c.type !== 'group') return false;
        if (q) {
          const title = (c.type === 'group' ? c.name : c.participant?.fullName || '').toLowerCase();
          return title.includes(q);
        }
        return true;
      })
      .sort((a, b) => (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0));
  }, [conversations, query, filter]);

  const activeConversation =
    conversations.find((c) => c.id === activeConversationId) ||
    (filter === 'all' && !query ? filteredConversations[0] : null) ||
    null;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConversation?.id, activeConversation?.messages?.length, activeConversation?.typing]);

  // In-chat search: loaded messages instantly via the store, upgraded
  // with the server search route when it is available.
  const activeConversationIdForSearch = activeConversation?.id;
  useEffect(() => {
    const q = chatSearchQuery.trim();
    if (!chatSearchOpen || !activeConversationIdForSearch || !q) {
      setChatSearchResults([]);
      setChatSearching(false);
      return undefined;
    }
    let cancelled = false;
    setChatSearching(true);
    const timer = setTimeout(() => {
      searchMessages(activeConversationIdForSearch, q)
        .then(({ items, source }) => {
          if (cancelled) return;
          setChatSearchResults(items);
          setChatSearchSource(source);
        })
        .catch(() => {
          if (!cancelled) setChatSearchResults([]);
        })
        .finally(() => {
          if (!cancelled) setChatSearching(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [chatSearchOpen, chatSearchQuery, activeConversationIdForSearch, searchMessages]);

  const jumpToMessage = (messageId) => {
    const el = document.getElementById(`msg-${messageId}`);
    if (!el) {
      toast.info(
        isBangla
          ? 'বার্তাটি এখনো লোড হয়নি — উপরে স্ক্রল করে আগের বার্তা লোড করুন।'
          : 'That message is not loaded yet — scroll up to load older messages.'
      );
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMessageId(messageId);
    setTimeout(() => setHighlightedMessageId(null), 2500);
  };

  const drafts = useMessagingStore((s) => s.drafts);
  const setDraft = useMessagingStore((s) => s.setDraft);
  const loadOlderMessages = useMessagingStore((s) => s.loadOlderMessages);
  const retryMessage = useMessagingStore((s) => s.retryMessage);
  const scrollBoxRef = useRef(null);
  const handleSelectConversation = (id) => {
    if (activeConversation) setDraft(activeConversation.id, messageText);
    setMessageText(drafts[id] || '');
    setActiveConversation(id);
    setReplyTo(null);
    setEditingMessage(null);
    setChatSearchOpen(false);
    setChatSearchQuery('');
    setForwardingMessage(null);
    setMobileChatOpen(true);
  };

  const reportSendError = (error, fallback) => {
    if (isFollowBackRequired(error)) {
      toast.error(followBackRequiredText(isBangla));
      // The chat is no longer mutual: refresh so the inbox hides it.
      loadConversations().catch(() => {});
      return;
    }
    toast.error(error?.message || fallback);
  };

  const handleSend = async (e) => {
    e?.preventDefault();
    if (!activeConversation || isComposerBlocked(activeConversation, currentUserId)) return;
    const trimmed = messageText.trim();
    if (!trimmed) return;

    try {
      if (editingMessage) {
        await editMessage(activeConversation.id, editingMessage.id, trimmed);
        setEditingMessage(null);
        setMessageText('');
        toast.success(isBangla ? 'বার্তা সম্পাদিত হয়েছে।' : 'Message updated.');
        return;
      }
      // Clear the composer up front: the optimistic bubble is already
      // in the list, and on failure it stays as a failed bubble with
      // Retry. Leaving the text in the input too made users send a
      // duplicate copy next to the failed one.
      const replyTarget = replyTo;
      setMessageText('');
      setDraft(activeConversation.id, '');
      setReplyTo(null);
      await sendMessage(activeConversation.id, {
        content: trimmed,
        type: 'text',
        replyTo: replyTarget?.id || null,
        replyToMessage: replyTarget,
      });
      const socket = getSocket();
      if (socket.connected) {
        socket.emit('typing:stop', { conversationId: activeConversation.id });
      }
    } catch (error) {
      reportSendError(
        error,
        isBangla ? 'বার্তা পাঠানো যায়নি।' : 'Could not send the message.'
      );
    }
  };

  const handleQuickLike = () => {
    if (!activeConversation || isComposerBlocked(activeConversation, currentUserId)) return;
    sendMessage(activeConversation.id, { content: '👍', type: 'text' }).catch(
      (error) => reportSendError(error, 'Failed.')
    );
  };

  const handleTyping = (value) => {
    if (isComposerBlocked(activeConversation, currentUserId)) return;
    setMessageText(value);
    if (activeConversation) setDraft(activeConversation.id, value);
    if (!activeConversation) return;
    const socket = getSocket();
    if (!socket.connected) return;
    socket.emit('typing:start', { conversationId: activeConversation.id });
    clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socket.emit('typing:stop', { conversationId: activeConversation.id });
    }, 2000);
  };

  // Only-admins-can-send groups: non-admin members get a disabled
  // composer + notice instead of a send that errors.
  const composerBlocked = isComposerBlocked(activeConversation, currentUserId);
  const detailAttemptedRef = useRef('');
  useEffect(() => {
    if (!activeConversation || !composerRoleUnknown(activeConversation, currentUserId)) return;
    if (detailAttemptedRef.current === activeConversation.id) return;
    detailAttemptedRef.current = activeConversation.id;
    loadConversationDetail(activeConversation.id).catch(() => {});
  }, [activeConversation, currentUserId, loadConversationDetail]);

  const activeTitle = activeConversation
    ? activeConversation.type === 'group'
      ? activeConversation.name
      : activeConversation.participant?.fullName || (isBangla ? 'সদস্য' : 'Member')
    : '';
  const storageConnected = Boolean(storage?.connected);

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'বার্তা — পাঠশালা CBS' : 'Messages — Pathshala CBS'}</title>
      </Helmet>

      <div className="card-surface overflow-hidden h-[calc(100vh-8.5rem)] lg:h-[calc(100vh-7rem)] min-h-[540px] flex">
        {/* Pane 1: Conversation Sidebar */}
        <div
          className={cn(
            'w-full md:w-80 lg:w-80 shrink-0 h-full',
            mobileChatOpen ? 'hidden md:block' : 'block'
          )}
        >
          <ConversationSidebar
            conversations={filteredConversations}
            activeId={activeConversation?.id}
            onSelect={handleSelectConversation}
            query={query}
            onQueryChange={setQuery}
            filter={filter}
            onFilterChange={setFilter}
            storageConnected={storageConnected}
          />
        </div>

        {/* Pane 2: Center Messenger-inspired Chat Window */}
        <div
          className={cn(
            'flex-1 min-w-0 flex flex-col h-full bg-surface',
            mobileChatOpen ? 'flex msg-slide-in md:animate-none' : 'hidden md:flex'
          )}
        >
          {!activeConversation ? (
            <div className="flex-1 flex items-center justify-center p-6">
              {isLoading ? (
                <p className="text-center text-sm text-ink-muted">
                  {isBangla ? 'কথোপকথন লোড হচ্ছে…' : 'Loading conversations…'}
                </p>
              ) : loadError ? (
                <p className="text-center text-sm text-ink-muted">
                  {loadError.message}
                </p>
              ) : conversations.length === 0 ? (
                <div className="max-w-md text-center space-y-3">
                  <span className="mx-auto h-14 w-14 rounded-2xl bg-secondary/10 text-secondary inline-flex items-center justify-center">
                    <Users className="h-7 w-7" aria-hidden="true" />
                  </span>
                  <h2 className="text-base font-bold text-ink">
                    {isBangla
                      ? 'এখনো কোনো ব্যক্তিগত চ্যাট নেই'
                      : 'No private chats yet'}
                  </h2>
                  <p className="text-sm leading-relaxed text-ink-muted">
                    {mutualRuleText(isBangla)}
                  </p>
                  <Link
                    to={ROUTES.MEMBERS}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-sm font-medium text-white shadow-sm transition-colors hover:bg-primary-hover"
                  >
                    <Users className="h-4 w-4" aria-hidden="true" />
                    {isBangla ? 'সদস্যদের খুঁজুন' : 'Find members to follow'}
                  </Link>
                </div>
              ) : (
                <p className="text-center text-sm text-ink-muted">
                  {isBangla
                    ? 'একটি কথোপকথন নির্বাচন করুন।'
                    : 'Select a conversation to start messaging.'}
                </p>
              )}
            </div>
          ) : (
            <>
              {/* Clean elevated chat header */}
              <div className="h-16 px-4 border-b border-line bg-surface flex items-center justify-between gap-3 shrink-0">
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => setMobileChatOpen(false)}
                    aria-label="Back to chats"
                    className="md:hidden h-9 w-9 rounded-full hover:bg-surface-muted inline-flex items-center justify-center cursor-pointer"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>
                  <Avatar
                    name={activeTitle}
                    src={activeConversation.participant?.avatarUrl}
                    size="md"
                    online={
                      activeConversation.type === 'private'
                        ? activeConversation.participant?.online
                        : undefined
                    }
                  />
                  <div className="min-w-0">
                    <h2 className="text-sm sm:text-base font-bold text-ink truncate">
                      {activeTitle}
                    </h2>
                    <p className="text-xs text-ink-muted truncate">
                      {activeConversation.typing
                        ? activeConversation.type === 'group' &&
                          activeConversation.typingUserName
                          ? `${activeConversation.typingUserName} ${isBangla ? 'লিখছেন…' : 'is typing…'}`
                          : isBangla
                            ? 'লিখছেন…'
                            : 'typing…'
                        : activeConversation.type === 'group'
                          ? `${activeConversation.members.length} ${isBangla ? 'জন সদস্য' : 'members'}`
                          : socketConnected
                            ? presenceLabel(activeConversation.participant, isBangla)
                            : isBangla
                              ? 'অফলাইন মোড — বার্তা পোলিংয়ে আসবে'
                              : 'Offline mode — polling for messages'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <Link
                    to={ROUTES.STORAGE_SETTINGS}
                    title={isBangla ? 'Drive স্টোরেজ স্ট্যাটাস' : 'Drive storage status'}
                    className={cn(
                      'hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-semibold transition-colors',
                      storageConnected
                        ? 'bg-success/15 text-success'
                        : 'bg-warning/15 text-amber-700 dark:text-amber-300'
                    )}
                  >
                    <HardDrive className="h-3.5 w-3.5" />
                    <span>
                      {storageConnected
                        ? isBangla
                          ? 'Drive যুক্ত'
                          : 'Drive On'
                        : isBangla
                          ? 'Drive যুক্ত নয়'
                          : 'Connect Drive'}
                    </span>
                  </Link>
                  <button
                    type="button"
                    onClick={() => setChatSearchOpen((v) => !v)}
                    aria-label={isBangla ? 'চ্যাটে খুঁজুন' : 'Search in conversation'}
                    aria-expanded={chatSearchOpen}
                    className={cn(
                      'h-9 w-9 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer',
                      chatSearchOpen ? 'bg-[#E7F3FF] text-[#0084FF] dark:bg-[#263951]' : 'hover:bg-surface-muted text-[#0084FF]'
                    )}
                  >
                    <Search className="h-5 w-5" />
                  </button>
                  <button type="button" disabled title={isBangla ? 'কল এখনো চালু হয়নি' : 'Calls are not available yet'} aria-label="Voice call (not available yet)" className="h-9 w-9 rounded-full inline-flex items-center justify-center text-[#0084FF] opacity-50 cursor-not-allowed"><Phone className="h-5 w-5" /></button>
                  <button type="button" disabled title={isBangla ? 'ভিডিও কল এখনো চালু হয়নি' : 'Video calls are not available yet'} aria-label="Video call (not available yet)" className="h-9 w-9 rounded-full inline-flex items-center justify-center text-[#0084FF] opacity-50 cursor-not-allowed"><Video className="h-5 w-5" /></button>
                  <button
                    type="button"
                    onClick={() => setShowInfo((v) => !v)}
                    aria-label="Toggle chat details"
                    className={cn(
                      'h-9 w-9 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer',
                      showInfo ? 'bg-[#E7F3FF] text-[#0084FF] dark:bg-[#263951]' : 'hover:bg-surface-muted text-[#0084FF]'
                    )}
                  >
                    <Info className="h-5 w-5" />
                  </button>
                </div>
              </div>

              {/* Group announcement strip */}
              {activeConversation.type === 'group' && activeConversation.announcement && (
                <div className="px-4 py-2 bg-accent/15 border-b border-accent/30 text-xs text-ink">
                  <strong className="font-semibold">
                    {isBangla ? 'ঘোষণা: ' : 'Announcement: '}
                  </strong>
                  {activeConversation.announcement}
                </div>
              )}

              {/* In-chat search */}
              {chatSearchOpen && (
                <div className="border-b border-line bg-surface px-3 py-2 shrink-0">
                  <div className="flex items-center gap-2">
                    <label className="relative flex-1">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted pointer-events-none" />
                      <input
                        value={chatSearchQuery}
                        onChange={(e) => setChatSearchQuery(e.target.value)}
                        autoFocus
                        placeholder={isBangla ? 'এই চ্যাটে বার্তা খুঁজুন' : 'Search messages in this chat'}
                        aria-label={isBangla ? 'এই চ্যাটে বার্তা খুঁজুন' : 'Search messages in this chat'}
                        className="w-full h-9 pl-9 pr-3 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-[#0084FF]/40"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={() => { setChatSearchOpen(false); setChatSearchQuery(''); }}
                      aria-label={isBangla ? 'খোঁজা বন্ধ করুন' : 'Close search'}
                      className="h-8 w-8 rounded-full hover:bg-surface-muted inline-flex items-center justify-center cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  {chatSearchQuery.trim() && (
                    <div className="mt-2 max-h-56 overflow-y-auto">
                      {chatSearching ? (
                        <p className="py-3 text-center text-xs text-ink-muted">
                          {isBangla ? 'খোঁজা হচ্ছে…' : 'Searching…'}
                        </p>
                      ) : chatSearchResults.length === 0 ? (
                        <p className="py-3 text-center text-xs text-ink-muted">
                          {isBangla ? 'কোনো বার্তা পাওয়া যায়নি।' : 'No messages found.'}
                        </p>
                      ) : (
                        <>
                          <p className="px-1 pb-1 text-[11px] text-ink-muted">
                            {chatSearchResults.length}{' '}
                            {isBangla ? 'টি ফলাফল' : 'results'}
                            {chatSearchSource === 'loaded'
                              ? isBangla ? ' (লোড হওয়া বার্তা থেকে)' : ' (from loaded messages)'
                              : ''}
                          </p>
                          {chatSearchResults.map((result) => (
                            <button
                              key={result.id}
                              type="button"
                              onClick={() => jumpToMessage(result.id)}
                              className="w-full rounded-xl px-2.5 py-2 text-left hover:bg-surface-muted cursor-pointer"
                            >
                              <span className="flex items-baseline justify-between gap-2">
                                <span className="text-xs font-semibold text-ink truncate">
                                  {result.senderName || (isBangla ? 'সদস্য' : 'Member')}
                                </span>
                                <span className="text-[11px] text-ink-muted shrink-0">
                                  {new Date(result.createdAt).toLocaleDateString(
                                    isBangla ? 'bn-BD' : 'en-US',
                                    { day: 'numeric', month: 'short' }
                                  )}
                                </span>
                              </span>
                              <span className="block truncate text-xs text-ink-muted">
                                {result.content}
                              </span>
                            </button>
                          ))}
                        </>
                      )}
                    </div>
                  )}
                </div>
              )}

              {/* Messages scroll area */}
              <div ref={scrollBoxRef} className="msg-scroll flex-1 overflow-y-auto px-3 sm:px-4 py-4"
                onScroll={(e) => {
                  const el = e.currentTarget;
                  if (el.scrollTop < 80 && activeConversation.hasMoreMessages) {
                    const prevHeight = el.scrollHeight;
                    loadOlderMessages(activeConversation.id).then(() => {
                      requestAnimationFrame(() => { el.scrollTop = el.scrollHeight - prevHeight; });
                    }).catch(() => {});
                  }
                }}>
                {activeConversation.hasMoreMessages && (
                  <p className="text-center text-[11px] text-ink-muted py-1">
                    {isBangla ? 'আগের বার্তা দেখতে উপরে স্ক্রল করুন' : 'Scroll up for older messages'}
                  </p>
                )}
                {activeConversation.messages.map((msg, idx, arr) => {
                  const prev = arr[idx - 1];
                  const next = arr[idx + 1];
                  const samePrev = prev && prev.senderId === msg.senderId && new Date(msg.createdAt) - new Date(prev.createdAt) < 5 * 60 * 1000;
                  const sameNext = next && next.senderId === msg.senderId && new Date(next.createdAt) - new Date(msg.createdAt) < 5 * 60 * 1000;
                  const groupPosition = samePrev && sameNext ? 'middle' : samePrev ? 'last' : sameNext ? 'first' : 'single';
                  const newDay = !prev || new Date(prev.createdAt).toDateString() !== new Date(msg.createdAt).toDateString();
                  const isLastOwn = msg.senderId === currentUserId && !arr.slice(idx + 1).some((m) => m.senderId === currentUserId);
                  // Divider uses the count captured when the chat was
                  // opened (unreadCount itself is already zeroed), and
                  // sticks to that message as new ones arrive.
                  const initialUnread =
                    activeConversation.initialUnreadCount ??
                    activeConversation.unreadCount ??
                    0;
                  const anchorIndex = activeConversation.initialUnreadAnchorId
                    ? arr.findIndex(
                        (m) => m.id === activeConversation.initialUnreadAnchorId
                      )
                    : -1;
                  const unreadStart =
                    anchorIndex >= 0
                      ? anchorIndex
                      : initialUnread > 0
                        ? Math.max(0, arr.length - initialUnread)
                        : -1;
                  return (
                    <div
                      key={msg.id}
                      id={`msg-${msg.id}`}
                      className={cn(
                        samePrev && !newDay ? 'mt-0.5' : 'mt-3',
                        highlightedMessageId === msg.id &&
                          'rounded-2xl bg-[#0084FF]/10 ring-1 ring-[#0084FF]/40 transition-colors'
                      )}
                    >
                      {idx === unreadStart && (
                        <div className="flex items-center gap-2 my-3" aria-label={isBangla ? 'নতুন বার্তা' : 'New messages'}>
                          <span className="flex-1 h-px bg-red-400/60" />
                          <span className="text-[11px] font-semibold text-red-500">{isBangla ? 'নতুন বার্তা' : 'New messages'}</span>
                          <span className="flex-1 h-px bg-red-400/60" />
                        </div>
                      )}
                      {newDay && (
                        <div className="flex justify-center my-3">
                          <span className="text-[11px] font-medium text-ink-muted">
                            {new Date(msg.createdAt).toLocaleDateString(isBangla ? 'bn-BD' : 'en-US', { weekday: 'short', day: 'numeric', month: 'short' })}
                            {' · '}
                            {new Date(msg.createdAt).toLocaleTimeString(isBangla ? 'bn-BD' : 'en-US', { hour: 'numeric', minute: '2-digit' })}
                          </span>
                        </div>
                      )}
                      <MessageBubble
                        message={msg}
                        isMine={msg.senderId === currentUserId}
                        showSenderName={activeConversation.type === 'group'}
                        groupPosition={groupPosition}
                        showAvatar={groupPosition === 'single' || groupPosition === 'last'}
                        onReply={(target) => { setEditingMessage(null); setReplyTo(target); }}
                        onReact={(msgId, emoji) => toggleMessageReaction(activeConversation.id, msgId, emoji).catch((err) => toast.error(err?.message || 'Failed.'))}
                        onEdit={(target) => { setReplyTo(null); setEditingMessage(target); setMessageText(target.content); }}
                        onDelete={async (target) => {
                          try {
                            await deleteMessage(activeConversation.id, target.id, { forEveryone: target.senderId === currentUserId });
                            toast.success(isBangla ? 'বার্তা মুছে ফেলা হয়েছে।' : 'Message deleted.');
                          } catch (err) { toast.error(err?.message || 'Delete failed.'); }
                        }}
                        onForward={(target) => { setForwardQuery(''); setForwardingMessage(target); }}
                        onRetry={(target) => retryMessage(activeConversation.id, target).catch((err) => toast.error(err?.message || 'Retry failed.'))}
                      />
                      {msg.forwarded && (
                        <p className={cn('mt-0.5 flex items-center gap-1 text-[11px] italic text-ink-muted', msg.senderId === currentUserId ? 'justify-end pr-1' : 'pl-9')}>
                          <Forward className="h-3 w-3" aria-hidden="true" />
                          {isBangla ? 'ফরওয়ার্ড করা' : 'Forwarded'}
                        </p>
                      )}
                      {/* Retry is always visible on a failed send, not
                          hover-only or hidden by bubble grouping. */}
                      {msg.status === 'failed' && (
                        <div className="flex justify-end mt-1 pr-1">
                          <button
                            type="button"
                            onClick={() => retryMessage(activeConversation.id, msg).catch((err) => toast.error(err?.message || 'Retry failed.'))}
                            className="inline-flex items-center gap-1 rounded-full bg-danger/10 px-2.5 py-1 text-[11px] font-semibold text-danger hover:bg-danger/20 cursor-pointer"
                          >
                            <RotateCcw className="h-3 w-3" aria-hidden="true" />
                            {isBangla ? 'পাঠানো যায়নি — আবার পাঠান' : 'Failed — retry'}
                          </button>
                        </div>
                      )}
                      {isLastOwn && msg.status === 'read' && activeConversation.type === 'private' && (
                        <div className="flex justify-end mt-1 pr-1" title={isBangla ? 'দেখা হয়েছে' : 'Seen'}>
                          <Avatar name={activeTitle} src={activeConversation.participant?.avatarUrl} size="sm" className="[&>span]:h-3.5 [&>span]:w-3.5 [&>span]:text-[7px]" />
                        </div>
                      )}
                    </div>
                  );
                })}
                {activeConversation.typing && (
                  <div className="flex items-end gap-1.5 mt-3 msg-pop" aria-label={isBangla ? 'লিখছেন' : 'Typing'}>
                    <Avatar
                      name={
                        activeConversation.type === 'group' &&
                        activeConversation.typingUserName
                          ? activeConversation.typingUserName
                          : activeTitle
                      }
                      size="sm"
                      className="[&>span]:h-7 [&>span]:w-7 [&>span]:text-[10px]"
                    />
                    {activeConversation.type === 'group' &&
                      activeConversation.typingUserName && (
                        <span className="text-[11px] font-medium text-ink-muted pb-1">
                          {activeConversation.typingUserName}
                        </span>
                      )}
                    <div className="flex items-center gap-1 rounded-[18px] bg-[#E4E6EB] dark:bg-[#3E4042] px-3 py-2.5">
                      <span className="msg-typing-dot h-2 w-2 rounded-full bg-ink-muted" />
                      <span className="msg-typing-dot h-2 w-2 rounded-full bg-ink-muted" />
                      <span className="msg-typing-dot h-2 w-2 rounded-full bg-ink-muted" />
                    </div>
                  </div>
                )}
                <div ref={endRef} />
              </div>

              {/* Reply / Edit bar */}
              {(replyTo || editingMessage) && (
                <div className="px-4 py-2 bg-surface border-t border-line flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 border-l-2 border-secondary pl-2.5">
                    <p className="font-semibold text-secondary">
                      {editingMessage
                        ? isBangla
                          ? 'বার্তা সম্পাদনা করছেন'
                          : 'Editing message'
                        : `${isBangla ? 'রিপ্লাই: ' : 'Replying to '}${replyTo.senderName}`}
                    </p>
                    <p className="text-ink-muted truncate">
                      {(editingMessage || replyTo).content}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setReplyTo(null);
                      setEditingMessage(null);
                      setMessageText('');
                    }}
                    aria-label="Cancel"
                    className="h-7 w-7 rounded-full hover:bg-surface-muted inline-flex items-center justify-center cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Rounded Messenger-style composer */}
              <div className="px-2 sm:px-3 py-2 bg-surface relative shrink-0">
                {composerBlocked && <OnlyAdminsNotice className="pb-1.5 pt-0" />}
                <form onSubmit={handleSend} className="flex items-center gap-2">
                  <AttachmentControls
                    conversationId={activeConversation.id}
                    isBangla={isBangla}
                    caption={messageText.trim()}
                    onSent={() => setMessageText('')}
                    disabled={composerBlocked}
                  />

                  <div className="relative flex-1">
                    <input
                      type="text"
                      value={messageText}
                      onChange={(e) => handleTyping(e.target.value)}
                      placeholder="Aa"
                      disabled={composerBlocked}
                      aria-label={isBangla ? 'বার্তা লিখুন' : 'Write a message'}
                      className="w-full h-10 pl-4 pr-11 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] text-[15px] text-ink placeholder:text-ink-muted focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed"
                    />
                    <button type="button" onClick={() => setEmojiOpen((v) => !v)} disabled={composerBlocked} aria-label="Emoji" className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-[#0084FF] inline-flex items-center justify-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"><Smile className="h-5 w-5" /></button>
                    {emojiOpen && !composerBlocked && (
                      <div onMouseLeave={() => setEmojiOpen(false)} className="absolute bottom-full right-0 mb-2 z-30 grid grid-cols-6 gap-0.5 rounded-2xl border border-line bg-surface shadow-xl p-2">
                        {['😀','😂','❤️','👍','😮','😢','😡','🎉','🙏','🔥','💡','📚'].map((e) => (
                          <button key={e} type="button" onClick={() => { handleTyping(messageText + e); setEmojiOpen(false); }} className="h-9 w-9 rounded-full hover:bg-surface-muted hover:scale-125 transition-transform text-lg cursor-pointer">{e}</button>
                        ))}
                      </div>
                    )}
                  </div>

                  {messageText.trim() ? (
                    <button
                      type="submit"
                      disabled={composerBlocked}
                      aria-label="Send message"
                      className="h-9 w-9 rounded-full text-[#0084FF] hover:bg-[#E7F3FF] dark:hover:bg-white/10 inline-flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <Send className="h-5 w-5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleQuickLike}
                      disabled={composerBlocked}
                      aria-label="Send thumbs up"
                      className="h-9 w-9 rounded-full hover:bg-surface-muted text-[#0084FF] inline-flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                    >
                      <ThumbsUp className="h-6 w-6 fill-[#0084FF]" />
                    </button>
                  )}
                </form>
              </div>
            </>
          )}
        </div>

        {/* Pane 3: Collapsible Right Chat Info Drawer */}
        {showInfo && activeConversation && (
          <div className="hidden xl:block w-72 shrink-0 h-full">
            <ChatInfoDrawer
              conversation={activeConversation}
              storageConnected={storageConnected}
              onToggleFlag={toggleConversationFlag}
              onClose={() => setShowInfo(false)}
            />
          </div>
        )}
      </div>

      {/* Forward picker: existing mutual chats and groups only —
          the backend re-checks membership/mutual rules per target. */}
      {forwardingMessage && activeConversation && (
        <div
          className="fixed inset-0 z-[90] flex items-center justify-center bg-black/50 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={isBangla ? 'বার্তা ফরওয়ার্ড করুন' : 'Forward message'}
          onClick={() => setForwardingMessage(null)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-surface shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 px-4 pt-4 pb-2">
              <h3 className="flex-1 text-base font-bold text-ink">
                {isBangla ? 'ফরওয়ার্ড করুন' : 'Forward to'}
              </h3>
              <button
                type="button"
                onClick={() => setForwardingMessage(null)}
                aria-label="Close"
                className="h-7 w-7 rounded-full inline-flex items-center justify-center text-ink-muted hover:bg-surface-muted cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="px-4 pb-2 truncate text-xs text-ink-muted">
              {forwardingMessage.content ||
                `[${forwardingMessage.type || 'message'}]`}
            </p>
            <div className="px-3 pb-2">
              <label className="relative block">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted pointer-events-none" />
                <input
                  value={forwardQuery}
                  onChange={(e) => setForwardQuery(e.target.value)}
                  autoFocus
                  placeholder={isBangla ? 'চ্যাট খুঁজুন' : 'Search chats'}
                  aria-label={isBangla ? 'চ্যাট খুঁজুন' : 'Search chats'}
                  className="w-full h-9 pl-9 pr-3 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-[#0084FF]/40"
                />
              </label>
            </div>
            <div className="max-h-[320px] overflow-y-auto px-1.5 pb-3">
              {conversations
                .filter((c) => c.id !== activeConversation.id && !c.isArchived)
                .filter((c) => {
                  const title = (
                    c.type === 'group' ? c.name : c.participant?.fullName || ''
                  ).toLowerCase();
                  return !forwardQuery.trim() || title.includes(forwardQuery.trim().toLowerCase());
                })
                .map((target) => {
                  const title =
                    target.type === 'group'
                      ? target.name
                      : target.participant?.fullName || (isBangla ? 'সদস্য' : 'Member');
                  return (
                    <button
                      key={target.id}
                      type="button"
                      disabled={forwardBusyId === target.id}
                      onClick={async () => {
                        setForwardBusyId(target.id);
                        try {
                          await forwardMessage(
                            activeConversation.id,
                            forwardingMessage,
                            target.id
                          );
                          toast.success(
                            isBangla ? 'বার্তা ফরওয়ার্ড হয়েছে।' : 'Message forwarded.'
                          );
                          setForwardingMessage(null);
                        } catch (error) {
                          toast.error(
                            error?.message ||
                              (isBangla ? 'ফরওয়ার্ড করা যায়নি।' : 'Could not forward the message.')
                          );
                        } finally {
                          setForwardBusyId(null);
                        }
                      }}
                      className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-surface-muted text-left cursor-pointer disabled:opacity-60"
                    >
                      <Avatar
                        name={title}
                        src={
                          target.type === 'group'
                            ? target.avatarUrl
                            : target.participant?.avatarUrl
                        }
                        size="md"
                      />
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-semibold truncate text-ink">
                          {title}
                        </span>
                        <span className="block text-xs truncate text-ink-muted">
                          {target.type === 'group'
                            ? isBangla ? 'গ্রুপ' : 'Group'
                            : isBangla ? 'ব্যক্তিগত চ্যাট' : 'Private chat'}
                        </span>
                      </span>
                      <Forward className="h-4 w-4 text-[#0084FF] shrink-0" aria-hidden="true" />
                    </button>
                  );
                })}
              {conversations.filter(
                (c) => c.id !== activeConversation.id && !c.isArchived
              ).length === 0 && (
                <p className="px-3 py-6 text-center text-sm text-ink-muted">
                  {isBangla
                    ? 'ফরওয়ার্ড করার মতো অন্য চ্যাট নেই।'
                    : 'No other chats to forward to yet.'}
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
