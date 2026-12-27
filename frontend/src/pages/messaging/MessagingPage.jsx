import { useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  FileText,
  Phone,
  Plus,
  Smile,
  HardDrive,
  ImagePlus,
  Info,
  Mic,
  Paperclip,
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
  const sendMediaMessage = useMessagingStore((s) => s.sendMediaMessage);
  const isLoading = useMessagingStore((s) => s.isLoading);
  const loadError = useMessagingStore((s) => s.error);
  const socketConnected = useMessagingStore((s) => s.socketConnected);
  const fileInputRef = useRef(null);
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
  const [attachOpen, setAttachOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [showInfo, setShowInfo] = useState(true);
  const [mobileChatOpen, setMobileChatOpen] = useState(false);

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
    conversations.find((c) => c.id === activeConversationId) || conversations[0] || null;

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [activeConversation?.id, activeConversation?.messages?.length, activeConversation?.typing]);

  const handleSelectConversation = (id) => {
    setActiveConversation(id);
    setReplyTo(null);
    setEditingMessage(null);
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
    if (!activeConversation) return;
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
      await sendMessage(activeConversation.id, {
        content: trimmed,
        type: 'text',
        replyTo: replyTo?.id || null,
      });
      setMessageText('');
      setReplyTo(null);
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
    if (!activeConversation) return;
    sendMessage(activeConversation.id, { content: '👍', type: 'text' }).catch(
      (error) => reportSendError(error, 'Failed.')
    );
  };

  const handleTyping = (value) => {
    setMessageText(value);
    if (!activeConversation) return;
    const socket = getSocket();
    if (!socket.connected) return;
    socket.emit('typing:start', { conversationId: activeConversation.id });
    clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socket.emit('typing:stop', { conversationId: activeConversation.id });
    }, 2000);
  };

  const handleAttachmentPick = (accept) => {
    setAttachOpen(false);
    if (!storage?.connected) {
      toast.warning(
        isBangla
          ? 'ব্যক্তিগত Google Drive সংযুক্ত নয়। মিডিয়া পাঠাতে Storage Settings থেকে Drive কানেক্ট করুন।'
          : 'Google Drive is not connected. Connect Drive in Storage Settings to send media.'
      );
      return;
    }
    if (fileInputRef.current) {
      fileInputRef.current.accept = accept;
      fileInputRef.current.click();
    }
  };

  const handleFileSelected = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !activeConversation) return;
    const type = file.type.startsWith('image/')
      ? 'image'
      : file.type.startsWith('video/')
        ? 'video'
        : file.type.startsWith('audio/')
          ? 'audio'
          : 'document';
    try {
      toast.info(isBangla ? 'আপলোড হচ্ছে…' : 'Uploading…');
      await sendMediaMessage(activeConversation.id, file, type, messageText.trim());
      setMessageText('');
      toast.success(isBangla ? 'মিডিয়া পাঠানো হয়েছে।' : 'Media sent.');
    } catch (error) {
      if (isFollowBackRequired(error)) {
        reportSendError(error, 'Failed.');
        return;
      }
      toast.error(
        error?.code === 'DRIVE_NOT_CONNECTED'
          ? isBangla
            ? 'Google Drive সংযুক্ত নয়। Storage Settings থেকে কানেক্ট করুন।'
            : 'Google Drive is not connected. Connect it in Storage Settings.'
          : error?.message || (isBangla ? 'আপলোড ব্যর্থ হয়েছে।' : 'Upload failed.')
      );
    }
  };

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
                      {activeConversation.type === 'group'
                        ? `${activeConversation.members.length} ${isBangla ? 'জন সদস্য' : 'members'}`
                        : activeConversation.typing
                          ? isBangla
                            ? 'লিখছেন…'
                            : 'typing…'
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

              {/* Messages scroll area */}
              <div className="msg-scroll flex-1 overflow-y-auto px-3 sm:px-4 py-4">
                {activeConversation.messages.map((msg, idx, arr) => {
                  const prev = arr[idx - 1];
                  const next = arr[idx + 1];
                  const samePrev = prev && prev.senderId === msg.senderId && new Date(msg.createdAt) - new Date(prev.createdAt) < 5 * 60 * 1000;
                  const sameNext = next && next.senderId === msg.senderId && new Date(next.createdAt) - new Date(msg.createdAt) < 5 * 60 * 1000;
                  const groupPosition = samePrev && sameNext ? 'middle' : samePrev ? 'last' : sameNext ? 'first' : 'single';
                  const newDay = !prev || new Date(prev.createdAt).toDateString() !== new Date(msg.createdAt).toDateString();
                  const isLastOwn = msg.senderId === currentUserId && !arr.slice(idx + 1).some((m) => m.senderId === currentUserId);
                  return (
                    <div key={msg.id} className={samePrev && !newDay ? 'mt-0.5' : 'mt-3'}>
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
                        onForward={() => toast.info(isBangla ? 'মেসেজ ফরওয়ার্ড এখনো চালু হয়নি।' : 'Message forwarding is not available yet.')}
                      />
                      {isLastOwn && msg.status === 'read' && activeConversation.type === 'private' && (
                        <div className="flex justify-end mt-1 pr-1" title={isBangla ? 'দেখা হয়েছে' : 'Seen'}>
                          <Avatar name={activeTitle} size="sm" className="[&>span]:h-3.5 [&>span]:w-3.5 [&>span]:text-[7px]" />
                        </div>
                      )}
                    </div>
                  );
                })}
                {activeConversation.typing && (
                  <div className="flex items-end gap-1.5 mt-3 msg-pop" aria-label={isBangla ? 'লিখছেন' : 'Typing'}>
                    <Avatar name={activeTitle} size="sm" className="[&>span]:h-7 [&>span]:w-7 [&>span]:text-[10px]" />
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
                {attachOpen && (
                  <div
                    onMouseLeave={() => setAttachOpen(false)}
                    className="absolute bottom-full left-4 mb-2 z-30 w-56 rounded-2xl border border-line bg-surface shadow-xl p-2 space-y-1 text-sm"
                  >
                    {[
                      { Icon: ImagePlus, bn: 'ছবি (JPEG/PNG/WebP)', en: 'Photo', color: 'text-secondary', accept: 'image/jpeg,image/png,image/webp,image/gif' },
                      { Icon: Video, bn: 'ভিডিও (MP4/WebM)', en: 'Video', color: 'text-primary dark:text-blue-300', accept: 'video/mp4,video/webm' },
                      { Icon: FileText, bn: 'ডকুমেন্ট (PDF/DOCX)', en: 'Document', color: 'text-accent-hover', accept: '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt' },
                      { Icon: Mic, bn: 'অডিও ফাইল', en: 'Audio file', color: 'text-success', accept: 'audio/*' },
                      { Icon: Paperclip, bn: 'GIF পাঠান', en: 'Send GIF', color: 'text-[#0084FF]', accept: 'image/gif' },
                    ].map((item) => (
                      <button
                        key={item.en}
                        type="button"
                        onClick={() => handleAttachmentPick(item.accept)}
                        className="w-full flex items-center gap-2.5 px-3 py-2 rounded-xl hover:bg-surface-muted text-ink text-left cursor-pointer text-xs font-medium"
                      >
                        <item.Icon className={cn('h-4 w-4', item.color)} />
                        <span>{isBangla ? item.bn : item.en}</span>
                      </button>
                    ))}
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  className="sr-only"
                  aria-label="Attach file"
                  onChange={handleFileSelected}
                />
                <form onSubmit={handleSend} className="flex items-center gap-2">
                  <button type="button" onClick={() => setAttachOpen((v) => !v)} aria-label="More actions" className="h-9 w-9 rounded-full hover:bg-surface-muted text-[#0084FF] inline-flex items-center justify-center shrink-0 cursor-pointer"><Plus className="h-6 w-6" /></button>
                  <button type="button" onClick={() => handleAttachmentPick('image/jpeg,image/png,image/webp,image/gif')} aria-label="Send photo" className="hidden sm:inline-flex h-9 w-9 rounded-full hover:bg-surface-muted text-[#0084FF] items-center justify-center shrink-0 cursor-pointer"><ImagePlus className="h-5 w-5" /></button>
                  <button type="button" onClick={() => handleAttachmentPick('audio/*')} aria-label="Send voice/audio file" title={isBangla ? 'অডিও ফাইল পাঠান' : 'Send audio file'} className="hidden sm:inline-flex h-9 w-9 rounded-full hover:bg-surface-muted text-[#0084FF] items-center justify-center shrink-0 cursor-pointer"><Mic className="h-5 w-5" /></button>

                  <div className="relative flex-1">
                    <input
                      type="text"
                      value={messageText}
                      onChange={(e) => handleTyping(e.target.value)}
                      placeholder="Aa"
                      aria-label={isBangla ? 'বার্তা লিখুন' : 'Write a message'}
                      className="w-full h-10 pl-4 pr-11 rounded-full bg-[#F0F2F5] dark:bg-[#3A3B3C] text-[15px] text-ink placeholder:text-ink-muted focus:outline-none"
                    />
                    <button type="button" onClick={() => setEmojiOpen((v) => !v)} aria-label="Emoji" className="absolute right-1.5 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full hover:bg-black/5 dark:hover:bg-white/10 text-[#0084FF] inline-flex items-center justify-center cursor-pointer"><Smile className="h-5 w-5" /></button>
                    {emojiOpen && (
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
                      aria-label="Send message"
                      className="h-9 w-9 rounded-full text-[#0084FF] hover:bg-[#E7F3FF] dark:hover:bg-white/10 inline-flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <Send className="h-5 w-5" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleQuickLike}
                      aria-label="Send thumbs up"
                      className="h-9 w-9 rounded-full hover:bg-surface-muted text-[#0084FF] inline-flex items-center justify-center shrink-0 cursor-pointer"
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
    </>
  );
}
