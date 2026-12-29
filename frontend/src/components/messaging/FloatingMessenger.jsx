import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Forward, Minus, Pencil, Reply, RotateCcw, Search, Send, Smile, SquarePen, ThumbsUp, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { AttachmentControls } from '@/components/messaging/AttachmentControls';
import {
  composerRoleUnknown,
  isComposerBlocked,
} from '@/components/messaging/composerAccess';
import { OnlyAdminsNotice } from '@/components/messaging/OnlyAdminsNotice';
import { InlineAttachment } from '@/components/messaging/InlineMedia';
import { Avatar } from '@/components/common/Avatar';
import { useMessagingStore } from '@/store/useMessagingStore';
import { useChatDockStore } from '@/store/useChatDockStore';
import { useTranslation } from '@/hooks/useTranslation';
import { getSocket } from '@/services/socketClient';
import { conversationsApi } from '@/services/api';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';
import { presenceLabel } from '@/utils/presence';
import { followBackRequiredText, isFollowBackRequired } from '@/utils/followGate';

const EMOJIS = ['😀', '😂', '❤️', '👍', '😮', '😢', '😡', '🎉', '🙏', '🔥', '💡', '📚'];

function convName(c) {
  return c.title || c.name || c.participant?.fullName || c.participant?.name || 'Chat';
}

function maxOpenWindows() {
  if (typeof window === 'undefined') return 3;
  if (window.innerWidth >= 1280) return 3;
  if (window.innerWidth >= 900) return 2;
  return 1;
}

function ChatWindow({ conversation, focused, isBangla }) {
  const sendMessage = useMessagingStore((s) => s.sendMessage);
  const loadConversations = useMessagingStore((s) => s.loadConversations);
  const setActiveConversation = useMessagingStore((s) => s.setActiveConversation);
  const minimizeChat = useChatDockStore((s) => s.minimizeChat);
  const closeChat = useChatDockStore((s) => s.closeChat);
  const focusChat = useChatDockStore((s) => s.focusChat);
  const [text, setText] = useState('');
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [replyTo, setReplyTo] = useState(null);
  const [editing, setEditing] = useState(null);
  const [forwardingMessage, setForwardingMessage] = useState(null);
  const [forwardBusyId, setForwardBusyId] = useState(null);
  const currentUserId = useMessagingStore((s) => s.currentUserId);
  const loadConversationDetail = useMessagingStore((s) => s.loadConversationDetail);
  const allConversations = useMessagingStore((s) => s.conversations);
  const forwardMessage = useMessagingStore((s) => s.forwardMessage);
  const toggleMessageReaction = useMessagingStore((s) => s.toggleMessageReaction);
  const editMessage = useMessagingStore((s) => s.editMessage);
  const deleteMessage = useMessagingStore((s) => s.deleteMessage);
  const retryMessage = useMessagingStore((s) => s.retryMessage);
  const scrollRef = useRef(null);
  const typingTimeoutRef = useRef(null);
  const id = conversation.id;
  const dockMessages = conversation.messages || [];
  const initialUnread =
    conversation.initialUnreadCount ?? conversation.unreadCount ?? 0;
  const anchorIndex = conversation.initialUnreadAnchorId
    ? dockMessages.findIndex((m) => m.id === conversation.initialUnreadAnchorId)
    : -1;
  const unreadStart =
    anchorIndex >= 0
      ? anchorIndex
      : initialUnread > 0
        ? Math.max(0, dockMessages.length - initialUnread)
        : -1;

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [conversation.messages?.length, conversation.typing]);

  // Only-admins-can-send groups: non-admin members get a disabled
  // composer + notice. Resolve an unknown role via the detail payload.
  const composerBlocked = isComposerBlocked(conversation, currentUserId);
  const detailAttemptedRef = useRef(false);
  useEffect(() => {
    if (detailAttemptedRef.current) return;
    if (!composerRoleUnknown(conversation, currentUserId)) return;
    detailAttemptedRef.current = true;
    loadConversationDetail(id).catch(() => {});
  }, [conversation, currentUserId, id, loadConversationDetail]);

  const focus = () => {
    focusChat(id);
    setActiveConversation(id);
  };

  const sendContent = async (content) => {
    if (isComposerBlocked(conversation, currentUserId)) return;
    if (editing) {
      await editMessage(id, editing.id, content);
      setEditing(null);
      return;
    }
    // Clear the reply bar up front; a failed send keeps its quote on
    // the failed bubble, which is the retry handle.
    const replyTarget = replyTo;
    setReplyTo(null);
    await sendMessage(id, {
      content,
      replyTo: replyTarget?.id || null,
      replyToMessage: replyTarget,
    }).catch((error) => {
      toast.error(
        isFollowBackRequired(error)
          ? followBackRequiredText(isBangla)
          : error?.message || (isBangla ? 'বার্তা পাঠানো যায়নি।' : 'Could not send the message.')
      );
      if (isFollowBackRequired(error)) loadConversations().catch(() => {});
      throw error;
    });
  };

  const send = async () => {
    const content = text.trim();
    if (!content) return;
    const wasEditing = Boolean(editing);
    setText('');
    setEmojiOpen(false);
    // Do NOT restore the text on a failed send: the failed bubble
    // already holds it with a Retry button, and restoring the input
    // invited sending a duplicate. Only an edit keeps its text.
    await sendContent(content).catch(() => {
      if (wasEditing) setText(content);
    });
  };

  const onType = (value) => {
    if (isComposerBlocked(conversation, currentUserId)) return;
    setText(value);
    const socket = getSocket();
    if (!socket.connected) return;
    socket.emit('typing:start', { conversationId: id });
    clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socket.emit('typing:stop', { conversationId: id });
    }, 1500);
  };

  return (
    <section
      aria-label={convName(conversation)}
      onMouseDown={focus}
      className={cn(
        'relative flex flex-col overflow-hidden rounded-t-2xl border border-b-0 border-line bg-surface shadow-2xl',
        'w-[min(100vw,340px)] h-[min(78dvh,460px)]',
        'max-sm:fixed max-sm:inset-x-0 max-sm:bottom-16 max-sm:w-full max-sm:h-[min(82dvh,560px)] max-sm:z-[85]',
        focused ? 'ring-1 ring-[#0084FF]/40' : ''
      )}
    >
      <header className="flex items-center gap-2 px-2.5 py-2 border-b border-line bg-surface shadow-[0_1px_4px_rgba(0,0,0,0.08)]">
        <Avatar
          name={convName(conversation)}
          src={conversation.type === 'group' ? conversation.avatarUrl : conversation.participant?.avatarUrl}
          size="sm"
          online={conversation.type === 'private' ? Boolean(conversation.participant?.online) : undefined}
        />
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-semibold leading-tight truncate text-ink">{convName(conversation)}</span>
          <span className="block text-[11px] leading-tight truncate text-ink-muted">
            {conversation.typing
              ? conversation.type === 'group' && conversation.typingUserName
                ? `${conversation.typingUserName} ${isBangla ? 'লিখছেন…' : 'is typing…'}`
                : isBangla
                  ? 'লিখছেন…'
                  : 'typing…'
              : conversation.type === 'group'
                ? `${conversation.members?.length || 0} ${isBangla ? 'জন সদস্য' : 'members'}`
                : presenceLabel(conversation.participant, isBangla)}
          </span>
        </span>
        <button type="button" aria-label={isBangla ? 'ছোট করুন' : 'Minimize'}
          onClick={(e) => { e.stopPropagation(); minimizeChat(id); }}
          className="h-7 w-7 rounded-full inline-flex items-center justify-center text-[#0084FF] hover:bg-surface-muted cursor-pointer">
          <Minus className="h-4 w-4" />
        </button>
        <button type="button" aria-label={isBangla ? 'বন্ধ করুন' : 'Close'}
          onClick={(e) => { e.stopPropagation(); closeChat(id); }}
          className="h-7 w-7 rounded-full inline-flex items-center justify-center text-[#0084FF] hover:bg-surface-muted cursor-pointer">
          <X className="h-4 w-4" />
        </button>
      </header>

      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-1.5 bg-surface">
        {dockMessages.map((m, idx) => (
          <div key={m.id}>
            {idx === unreadStart && (
              <div className="flex items-center gap-2 my-2" aria-label={isBangla ? 'নতুন বার্তা' : 'New messages'}>
                <span className="flex-1 h-px bg-red-400/60" />
                <span className="text-[11px] font-semibold text-red-500">{isBangla ? 'নতুন বার্তা' : 'New messages'}</span>
                <span className="flex-1 h-px bg-red-400/60" />
              </div>
            )}
            <div className={cn('group flex items-end gap-1.5', m.type === 'system' ? 'justify-center' : m.isMine ? 'justify-end' : 'justify-start')}>
              {m.type !== 'system' && !m.isMine && (
                <Avatar name={m.senderName || convName(conversation)} src={m.senderAvatarUrl} size="xs" />
              )}
              {m.type === 'system' ? (
                <p className="max-w-[90%] rounded-full bg-success/10 px-3 py-1.5 text-center text-xs font-medium text-ink">{m.content}</p>
              ) : (
                <div className={cn('flex max-w-[85%] flex-col', m.isMine ? 'items-end' : 'items-start')}>
                  {conversation.type === 'group' && !m.isMine && m.senderName && (
                    <span className="text-[11px] font-medium text-ink-muted mb-0.5">{m.senderName}</span>
                  )}
                  {/* Reply quote */}
                  {m.replyTo && typeof m.replyTo === 'object' && (
                    <div className={cn(
                      'mb-0.5 max-w-full rounded-xl border-l-2 px-2.5 py-1.5 text-xs',
                      m.isMine ? 'bg-[#0084FF]/15 border-[#0084FF] text-ink-muted' : 'bg-surface-muted border-secondary text-ink-muted'
                    )}>
                      {m.replyTo.senderName && (
                        <p className="font-semibold truncate">{m.replyTo.senderName}</p>
                      )}
                      <p className="truncate">
                        {m.replyTo.deletedForAll
                          ? isBangla ? 'বার্তাটি মুছে ফেলা হয়েছে' : 'This message was deleted'
                          : m.replyTo.content || ''}
                      </p>
                    </div>
                  )}
                  {m.attachment ? (
                    <div className={cn('px-3 py-2 rounded-2xl text-sm', m.isMine ? 'bg-[#0084FF] text-white' : 'bg-surface-muted text-ink')}>
                      <InlineAttachment message={m} isMine={m.isMine} isBangla={isBangla} compact />
                      {m.content ? <p className="mt-1 break-words">{m.content}</p> : null}
                    </div>
                  ) : /^(\p{Extended_Pictographic}|\uFE0F|\u200D)+$/u.test((m.content || m.text || '').trim()) && !m.deletedForAll ? (
                    <div className="text-4xl leading-none py-0.5" aria-label={m.content || m.text}>{m.content || m.text}</div>
                  ) : (
                    <div className={cn('px-3 py-1.5 rounded-2xl text-sm break-words',
                      m.isMine ? 'bg-[#0084FF] text-white' : 'bg-surface-muted text-ink')}>
                      {m.deletedForAll ? (isBangla ? 'বার্তাটি মুছে ফেলা হয়েছে' : 'This message was deleted') : m.content || m.text || ''}
                      {m.edited && !m.deletedForAll && (
                        <span className="ml-1.5 text-[10px] opacity-70">{isBangla ? 'সম্পাদিত' : 'edited'}</span>
                      )}
                    </div>
                  )}
                  {m.forwarded && (
                    <span className="mt-0.5 inline-flex items-center gap-1 text-[11px] italic text-ink-muted">
                      <Forward className="h-3 w-3" aria-hidden="true" />
                      {isBangla ? 'ফরওয়ার্ড করা' : 'Forwarded'}
                    </span>
                  )}
                  {/* Retry is always visible on a failed send. */}
                  {m.status === 'failed' && (
                    <button
                      type="button"
                      onClick={() => retryMessage(id, m).catch((e) => toast.error(e?.message || 'Retry failed.'))}
                      className="mt-1 inline-flex items-center gap-1 rounded-full bg-danger/10 px-2.5 py-1 text-[11px] font-semibold text-danger hover:bg-danger/20 cursor-pointer"
                    >
                      <RotateCcw className="h-3 w-3" aria-hidden="true" />
                      {isBangla ? 'পাঠানো যায়নি — আবার পাঠান' : 'Failed — retry'}
                    </button>
                  )}
                </div>
              )}
              {m.type !== 'system' && !m.deletedForAll && (
                <span className={cn('opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-0.5 shrink-0', m.isMine && 'order-first')}>
                  <button type="button" aria-label="React" onClick={() => toggleMessageReaction(id, m.id, '❤️').catch(() => {})}
                    className="h-6 w-6 rounded-full hover:bg-surface-muted text-xs cursor-pointer">❤️</button>
                  <button type="button" aria-label="Reply" onClick={() => { setEditing(null); setReplyTo(m); }}
                    className="h-6 w-6 rounded-full hover:bg-surface-muted inline-flex items-center justify-center text-ink-muted cursor-pointer"><Reply className="h-3.5 w-3.5" /></button>
                  <button type="button" aria-label="Forward" onClick={() => setForwardingMessage(m)}
                    className="h-6 w-6 rounded-full hover:bg-surface-muted inline-flex items-center justify-center text-ink-muted cursor-pointer"><Forward className="h-3.5 w-3.5" /></button>
                  {m.isMine && m.type === 'text' && m.status !== 'failed' && (
                    <button type="button" aria-label="Edit" onClick={() => { setReplyTo(null); setEditing(m); setText(m.content || ''); }}
                      className="h-6 w-6 rounded-full hover:bg-surface-muted inline-flex items-center justify-center text-ink-muted cursor-pointer"><Pencil className="h-3.5 w-3.5" /></button>
                  )}
                  {m.isMine && (
                    <button type="button" aria-label="Delete"
                      onClick={() => deleteMessage(id, m.id, { forEveryone: true }).catch((e) => toast.error(e?.message || 'Delete failed.'))}
                      className="h-6 w-6 rounded-full hover:bg-danger/10 inline-flex items-center justify-center text-ink-muted hover:text-danger cursor-pointer"><Trash2 className="h-3.5 w-3.5" /></button>
                  )}
                </span>
              )}
              {(m.reactions?.length > 0) && (
                <span className="text-xs shrink-0">{m.reactions.map((r) => r.emoji).join('')}</span>
              )}
            </div>
          </div>
        ))}
        {conversation.typing && (
          <div className="flex items-center gap-1.5" aria-label={isBangla ? 'লিখছেন' : 'typing'}>
            <div className="flex items-center gap-1 px-3 py-2 w-fit rounded-2xl bg-surface-muted">
              <span className="msg-typing-dot h-2 w-2 rounded-full bg-ink-muted" />
              <span className="msg-typing-dot h-2 w-2 rounded-full bg-ink-muted" />
              <span className="msg-typing-dot h-2 w-2 rounded-full bg-ink-muted" />
            </div>
            {conversation.type === 'group' && conversation.typingUserName && (
              <span className="text-[11px] font-medium text-ink-muted">
                {conversation.typingUserName}
              </span>
            )}
          </div>
        )}
      </div>

      {(replyTo || editing) && (
        <div className="flex items-center gap-2 px-3 py-1.5 border-t border-line bg-surface text-xs">
          <span className="flex-1 min-w-0 truncate text-ink-muted">
            {editing ? (isBangla ? 'সম্পাদনা: ' : 'Editing: ') : `${isBangla ? 'রিপ্লাই: ' : 'Replying to '}${replyTo.senderName || ''} `}
            {(editing || replyTo).content}
          </span>
          <button type="button" aria-label="Cancel" onClick={() => { setReplyTo(null); setEditing(null); setText(''); }}
            className="h-6 w-6 rounded-full hover:bg-surface-muted inline-flex items-center justify-center cursor-pointer"><X className="h-3.5 w-3.5" /></button>
        </div>
      )}
      {composerBlocked && (
        <OnlyAdminsNotice className="border-t border-line bg-surface pb-0 pt-2" />
      )}
      <div className="relative flex items-end gap-1 p-2 border-t border-line bg-surface">
        <AttachmentControls conversationId={id} isBangla={isBangla} compact caption={text.trim()} onSent={() => setText('')} disabled={composerBlocked} />
        <div className="relative flex-1">
          <input
            value={text}
            onChange={(e) => onType(e.target.value)}
            onFocus={focus}
            onKeyDown={(e) => e.key === 'Enter' && send()}
            placeholder={isBangla ? 'মেসেজ…' : 'Message…'}
            disabled={composerBlocked}
            aria-label={isBangla ? 'বার্তা লিখুন' : 'Write a message'}
            className="w-full h-9 pl-3 pr-9 rounded-full bg-surface-muted text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-[#0084FF]/40 disabled:opacity-50 disabled:cursor-not-allowed"
          />
          <button type="button" aria-label="Emoji" disabled={composerBlocked} onClick={() => setEmojiOpen((v) => !v)}
            className="absolute right-1 top-1/2 -translate-y-1/2 h-7 w-7 rounded-full text-[#0084FF] inline-flex items-center justify-center hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">
            <Smile className="h-5 w-5" />
          </button>
          {emojiOpen && !composerBlocked && (
            <div className="absolute bottom-11 right-0 z-10 grid grid-cols-6 gap-0.5 rounded-2xl border border-line bg-surface p-2 shadow-2xl">
              {EMOJIS.map((e) => (
                <button key={e} type="button" aria-label={e}
                  onClick={() => { setText((t) => t + e); setEmojiOpen(false); }}
                  className="h-8 w-8 rounded-lg text-lg hover:bg-surface-muted cursor-pointer">{e}</button>
              ))}
            </div>
          )}
        </div>
        {text.trim() ? (
          <button type="button" onClick={send} disabled={composerBlocked} aria-label={isBangla ? 'পাঠান' : 'Send'}
            className="h-9 w-9 shrink-0 rounded-full text-[#0084FF] inline-flex items-center justify-center hover:bg-surface-muted cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">
            <Send className="h-5 w-5" />
          </button>
        ) : (
          <button type="button" onClick={() => sendContent('👍').catch(() => {})} disabled={composerBlocked} aria-label={isBangla ? 'লাইক পাঠান' : 'Send thumbs up'}
            className="h-9 w-9 shrink-0 rounded-full text-[#0084FF] inline-flex items-center justify-center hover:bg-surface-muted cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">
            <ThumbsUp className="h-5 w-5 fill-current" />
          </button>
        )}
      </div>

      {/* Forward picker overlay */}
      {forwardingMessage && (
        <div className="absolute inset-0 z-20 flex flex-col bg-surface">
          <div className="flex items-center gap-2 px-3 py-2.5 border-b border-line">
            <h3 className="flex-1 text-sm font-bold text-ink">
              {isBangla ? 'ফরওয়ার্ড করুন' : 'Forward to'}
            </h3>
            <button type="button" aria-label="Close" onClick={() => setForwardingMessage(null)}
              className="h-7 w-7 rounded-full inline-flex items-center justify-center text-ink-muted hover:bg-surface-muted cursor-pointer">
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="px-3 py-2 truncate text-xs text-ink-muted">
            {forwardingMessage.content || `[${forwardingMessage.type || 'message'}]`}
          </p>
          <div className="flex-1 overflow-y-auto px-1.5 pb-2">
            {allConversations
              .filter((c) => c.id !== id && !c.isArchived)
              .map((target) => (
                <button
                  key={target.id}
                  type="button"
                  disabled={forwardBusyId === target.id}
                  onClick={async () => {
                    setForwardBusyId(target.id);
                    try {
                      await forwardMessage(id, forwardingMessage, target.id);
                      toast.success(isBangla ? 'বার্তা ফরওয়ার্ড হয়েছে।' : 'Message forwarded.');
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
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl hover:bg-surface-muted text-left cursor-pointer disabled:opacity-60"
                >
                  <Avatar
                    name={convName(target)}
                    src={target.type === 'group' ? target.avatarUrl : target.participant?.avatarUrl}
                    size="sm"
                  />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold truncate text-ink">{convName(target)}</span>
                    <span className="block text-[11px] truncate text-ink-muted">
                      {target.type === 'group'
                        ? isBangla ? 'গ্রুপ' : 'Group'
                        : isBangla ? 'ব্যক্তিগত চ্যাট' : 'Private chat'}
                    </span>
                  </span>
                  <Forward className="h-4 w-4 text-[#0084FF] shrink-0" aria-hidden="true" />
                </button>
              ))}
            {allConversations.filter((c) => c.id !== id && !c.isArchived).length === 0 && (
              <p className="px-3 py-6 text-center text-sm text-ink-muted">
                {isBangla ? 'ফরওয়ার্ড করার মতো অন্য চ্যাট নেই।' : 'No other chats to forward to yet.'}
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  );
}


/** New-chat picker: mutual-follow members only (private chat rule). */
function NewChatPicker({ isBangla, onClose, onPick }) {
  const [members, setMembers] = useState(null);
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState(null);
  useEffect(() => {
    conversationsApi.mutualMembers().then(setMembers).catch(() => setMembers([]));
  }, []);
  const q = query.trim().toLowerCase();
  const filtered = (members || []).filter(
    (m) => !q || m.fullName?.toLowerCase().includes(q) || m.username?.toLowerCase().includes(q)
  );
  return (
    <div className="absolute bottom-14 right-0 w-[min(92vw,320px)] rounded-2xl border border-line bg-surface shadow-2xl overflow-hidden">
      <div className="flex items-center gap-2 px-4 pt-3 pb-2">
        <h3 className="flex-1 text-base font-bold text-ink">{isBangla ? 'নতুন মেসেজ' : 'New message'}</h3>
        <button type="button" onClick={onClose} aria-label="Close"
          className="h-7 w-7 rounded-full inline-flex items-center justify-center text-ink-muted hover:bg-surface-muted cursor-pointer">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="px-3 pb-2">
        <label className="relative block">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted pointer-events-none" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} autoFocus
            placeholder={isBangla ? 'সদস্য খুঁজুন' : 'Search members'}
            className="w-full h-9 pl-9 pr-3 rounded-full bg-surface-muted text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-[#0084FF]/40" />
        </label>
      </div>
      <div className="max-h-[320px] overflow-y-auto px-1.5 pb-2">
        {members === null && <p className="px-3 py-6 text-center text-sm text-ink-muted">{isBangla ? 'লোড হচ্ছে…' : 'Loading…'}</p>}
        {members !== null && filtered.length === 0 && (
          <p className="px-3 py-6 text-center text-sm leading-relaxed text-ink-muted">
            {isBangla
              ? 'এখনো কোনো বন্ধু নেই। যারা আপনাকে ফলো ব্যাক করেছেন, শুধু তাদের সঙ্গেই চ্যাট করা যাবে।'
              : 'No friends yet. You can chat with members who follow you back.'}
          </p>
        )}
        {filtered.map((m) => (
          <button key={m.id} type="button" disabled={busyId === m.id}
            onClick={async () => { setBusyId(m.id); try { await onPick(m); } finally { setBusyId(null); } }}
            className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-surface-muted text-left transition-colors cursor-pointer disabled:opacity-60">
            <Avatar name={m.fullName} src={m.avatarUrl} size="md" />
            <span className="flex-1 min-w-0">
              <span className="block text-sm font-semibold truncate text-ink">{m.fullName}</span>
              <span className="block text-xs truncate text-ink-muted">@{m.username}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Facebook-style chat dock: open windows side by side along the bottom,
 * minimized chats as a round avatar stack at the bottom-right corner.
 */
export function FloatingMessenger() {
  const { isBangla } = useTranslation();
  const location = useLocation();
  const conversations = useMessagingStore((s) => s.conversations);
  const loadConversations = useMessagingStore((s) => s.loadConversations);
  const setActiveConversation = useMessagingStore((s) => s.setActiveConversation);
  const windows = useChatDockStore((s) => s.windows);
  const focusedId = useChatDockStore((s) => s.focusedId);
  const openChat = useChatDockStore((s) => s.openChat);
  const closeChat = useChatDockStore((s) => s.closeChat);
  const startDirectConversation = useMessagingStore((s) => s.startDirectConversation);
  const [pickerOpen, setPickerOpen] = useState(false);

  const hidden = location.pathname.startsWith(ROUTES.MESSAGES);

  const loadMessages = useMessagingStore((s) => s.loadMessages);
  useEffect(() => {
    loadConversations()
      .then(() => {
        // Restored dock windows need their messages loaded too.
        useChatDockStore.getState().windows
          .filter((w) => !w.minimized)
          .forEach((w) => loadMessages(w.id).catch(() => {}));
      })
      .catch(() => {});
  }, [loadConversations, loadMessages]);
  useEffect(() => {
    const onOpen = (e) => {
      if (!e.detail?.id) return;
      openChat(e.detail.id, maxOpenWindows());
      setActiveConversation(e.detail.id);
    };
    window.addEventListener('pathshala:open-chat', onOpen);
    return () => window.removeEventListener('pathshala:open-chat', onOpen);
  }, [openChat, setActiveConversation]);

  if (hidden) return null;

  const byId = new Map(conversations.map((c) => [c.id, c]));
  const openWindows = windows.filter((w) => !w.minimized && byId.has(w.id));
  const minimized = windows.filter((w) => w.minimized && byId.has(w.id));

  return (
    <div className="fixed bottom-0 right-3 sm:right-5 z-[80] flex items-end gap-3 pointer-events-none">
      <div className="flex items-end gap-3 pointer-events-auto max-sm:contents">
        {openWindows.map((w) => (
          <ChatWindow
            key={w.id}
            conversation={byId.get(w.id)}
            focused={focusedId === w.id}
            isBangla={isBangla}
          />
        ))}
      </div>

      <div className="flex flex-col items-center gap-2 pb-20 lg:pb-5 pointer-events-auto">
        {minimized.map((w) => {
          const c = byId.get(w.id);
          return (
            <span key={w.id} className="group relative">
              <button
                type="button"
                title={convName(c)}
                aria-label={`${convName(c)}${c.unreadCount ? ` (${c.unreadCount})` : ''}`}
                onClick={() => { openChat(w.id, maxOpenWindows()); setActiveConversation(w.id); }}
                className="relative block rounded-full shadow-xl ring-2 ring-surface hover:scale-105 active:scale-95 transition-transform cursor-pointer"
              >
                <Avatar
                  name={convName(c)}
                  src={c.type === 'group' ? c.avatarUrl : c.participant?.avatarUrl}
                  size="lg"
                  online={c.type === 'private' ? Boolean(c.participant?.online) : undefined}
                />
                {c.unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[20px] h-5 px-1 rounded-full bg-red-500 text-white text-[10px] font-bold inline-flex items-center justify-center ring-2 ring-surface">
                    {c.unreadCount > 9 ? '9+' : c.unreadCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                aria-label={isBangla ? 'বন্ধ করুন' : 'Close'}
                onClick={() => closeChat(w.id)}
                className="absolute -top-1.5 -left-1.5 h-5 w-5 rounded-full bg-surface border border-line text-ink-muted shadow inline-flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          );
        })}

        <span className="relative">
          {pickerOpen && (
            <NewChatPicker
              isBangla={isBangla}
              onClose={() => setPickerOpen(false)}
              onPick={async (member) => {
                try {
                  const conversation = await startDirectConversation(member.id);
                  setPickerOpen(false);
                  openChat(conversation.id, maxOpenWindows());
                  setActiveConversation(conversation.id);
                } catch (error) {
                  toast.error(
                    isFollowBackRequired(error)
                      ? followBackRequiredText(isBangla)
                      : error?.message || (isBangla ? 'চ্যাট শুরু করা যায়নি।' : 'Could not start the chat.')
                  );
                }
              }}
            />
          )}
          <button
            type="button"
            onClick={() => setPickerOpen((v) => !v)}
            aria-label={isBangla ? 'নতুন মেসেজ' : 'New message'}
            aria-expanded={pickerOpen}
            className="relative h-12 w-12 rounded-full bg-surface text-ink border border-line shadow-xl inline-flex items-center justify-center hover:scale-105 active:scale-95 transition-transform cursor-pointer"
          >
            <SquarePen className="h-5 w-5" />
          </button>
        </span>
      </div>
    </div>
  );
}
