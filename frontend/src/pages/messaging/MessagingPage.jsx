import { useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  FileText,
  HardDrive,
  ImagePlus,
  Info,
  Mic,
  Paperclip,
  Send,
  ThumbsUp,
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
import { getSocket } from '@/services/socketClient';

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

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [messageText, setMessageText] = useState('');
  const [replyTo, setReplyTo] = useState(null);
  const [editingMessage, setEditingMessage] = useState(null);
  const [attachOpen, setAttachOpen] = useState(false);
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
  }, [activeConversation?.id, activeConversation?.messages?.length]);

  const handleSelectConversation = (id) => {
    setActiveConversation(id);
    setReplyTo(null);
    setEditingMessage(null);
    setMobileChatOpen(true);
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
      toast.error(error?.message || (isBangla ? 'বার্তা পাঠানো যায়নি।' : 'Could not send the message.'));
    }
  };

  const handleQuickLike = () => {
    if (!activeConversation) return;
    sendMessage(activeConversation.id, { content: '👍', type: 'text' }).catch((error) =>
      toast.error(error?.message || 'Failed.')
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
            'flex-1 min-w-0 flex flex-col h-full bg-bg/50',
            mobileChatOpen ? 'flex' : 'hidden md:flex'
          )}
        >
          {!activeConversation ? (
            <div className="flex-1 flex items-center justify-center p-6 text-center text-sm text-ink-muted">
              {isLoading
                ? isBangla
                  ? 'কথোপকথন লোড হচ্ছে…'
                  : 'Loading conversations…'
                : loadError
                  ? loadError.message
                  : conversations.length === 0
                    ? isBangla
                      ? 'এখনো কোনো কথোপকথন নেই। সদস্য প্রোফাইল থেকে বার্তা শুরু করুন।'
                      : 'No conversations yet. Start one from a member profile.'
                    : isBangla
                      ? 'একটি কথোপকথন নির্বাচন করুন।'
                      : 'Select a conversation to start messaging.'}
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
                          : activeConversation.participant?.online
                            ? isBangla
                              ? 'এখন সক্রিয়'
                              : 'Active now'
                            : socketConnected
                              ? isBangla
                                ? 'সম্প্রতি সক্রিয় ছিলেন'
                                : 'Recently active'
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
                    onClick={() => setShowInfo((v) => !v)}
                    aria-label="Toggle chat details"
                    className={cn(
                      'h-9 w-9 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer',
                      showInfo
                        ? 'bg-primary/10 text-primary dark:bg-secondary/20 dark:text-blue-200'
                        : 'hover:bg-surface-muted text-ink-muted'
                    )}
                  >
                    <Info className="h-4 w-4" />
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
              <div className="flex-1 overflow-y-auto px-4 py-5 space-y-3.5">
                {activeConversation.messages.map((msg) => (
                  <MessageBubble
                    key={msg.id}
                    message={msg}
                    isMine={msg.senderId === currentUserId}
                    showSenderName={activeConversation.type === 'group'}
                    onReply={(target) => {
                      setEditingMessage(null);
                      setReplyTo(target);
                    }}
                    onReact={(msgId, emoji) =>
                      toggleMessageReaction(activeConversation.id, msgId, emoji).catch((err) =>
                        toast.error(err?.message || 'Failed.')
                      )
                    }
                    onEdit={(target) => {
                      setReplyTo(null);
                      setEditingMessage(target);
                      setMessageText(target.content);
                    }}
                    onDelete={async (target) => {
                      try {
                        await deleteMessage(activeConversation.id, target.id, {
                          forEveryone: target.senderId === currentUserId,
                        });
                        toast.success(isBangla ? 'বার্তা মুছে ফেলা হয়েছে।' : 'Message deleted.');
                      } catch (err) {
                        toast.error(err?.message || 'Delete failed.');
                      }
                    }}
                    onForward={() =>
                      toast.info(
                        isBangla
                          ? 'মেসেজ ফরওয়ার্ড এখনো চালু হয়নি।'
                          : 'Message forwarding is not available yet.'
                      )
                    }
                  />
                ))}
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
              <div className="px-3 sm:px-4 py-3 border-t border-line bg-surface relative shrink-0">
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
                  <button
                    type="button"
                    onClick={() => setAttachOpen((v) => !v)}
                    aria-label="Attach media"
                    className="h-10 w-10 rounded-full hover:bg-surface-muted text-secondary inline-flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Paperclip className="h-5 w-5" />
                  </button>

                  <input
                    type="text"
                    value={messageText}
                    onChange={(e) => handleTyping(e.target.value)}
                    placeholder={isBangla ? 'একটি বার্তা লিখুন...' : 'Aa'}
                    aria-label={isBangla ? 'বার্তা লিখুন' : 'Write a message'}
                    className="flex-1 h-10 px-4 rounded-full bg-surface-muted text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-secondary/35"
                  />

                  {messageText.trim() ? (
                    <button
                      type="submit"
                      aria-label="Send message"
                      className="h-10 w-10 rounded-full bg-gradient-to-br from-primary to-secondary text-white inline-flex items-center justify-center shrink-0 cursor-pointer hover:brightness-105 shadow-xs"
                    >
                      <Send className="h-4 w-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleQuickLike}
                      aria-label="Send thumbs up"
                      className="h-10 w-10 rounded-full hover:bg-surface-muted text-secondary inline-flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <ThumbsUp className="h-5 w-5" />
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
