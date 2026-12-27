import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { MessageCircle, Send, X, ChevronLeft, ExternalLink, FileText, Mic } from 'lucide-react';
import { AttachmentControls } from '@/components/messaging/AttachmentControls';
import { storageApi } from '@/services/api';
import { toast } from 'sonner';
import { Avatar } from '@/components/common/Avatar';
import { useMessagingStore } from '@/store/useMessagingStore';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';
import { presenceLabel } from '@/utils/presence';
import {
  followBackRequiredText,
  isFollowBackRequired,
  mutualRuleText,
} from '@/utils/followGate';

function convName(c) {
  return c.title || c.participant?.fullName || c.participant?.name || 'Chat';
}

export function FloatingMessenger() {
  const { isBangla } = useTranslation();
  const location = useLocation();
  const conversations = useMessagingStore((s) => s.conversations);
  const loadConversations = useMessagingStore((s) => s.loadConversations);
  const setActiveConversation = useMessagingStore((s) => s.setActiveConversation);
  const sendMessage = useMessagingStore((s) => s.sendMessage);
  const [open, setOpen] = useState(false);
  const [activeId, setActiveId] = useState(null);
  const [text, setText] = useState('');
  const scrollRef = useRef(null);

  const hidden = location.pathname.startsWith(ROUTES.MESSAGES);
  const unread = conversations.reduce((n, c) => n + (c.unreadCount || 0), 0);
  const active = conversations.find((c) => c.id === activeId);

  useEffect(() => { loadConversations().catch(() => {}); }, [loadConversations]);
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [active?.messages?.length, open]);

  if (hidden) return null;

  const openChat = (id) => { setActiveId(id); setActiveConversation(id); };
  const send = async () => {
    const content = text.trim();
    if (!content || !activeId) return;
    setText('');
    await sendMessage(activeId, { content }).catch((error) => {
      setText(content);
      toast.error(
        isFollowBackRequired(error)
          ? followBackRequiredText(isBangla)
          : error?.message || (isBangla ? 'বার্তা পাঠানো যায়নি।' : 'Could not send the message.')
      );
      if (isFollowBackRequired(error)) loadConversations().catch(() => {});
    });
  };

  return (
    <div className="fixed bottom-20 lg:bottom-6 right-4 z-[60] flex flex-col items-end gap-3">
      {open && (
        <div className="w-[min(92vw,360px)] h-[min(70vh,520px)] rounded-2xl border border-line bg-surface shadow-2xl flex flex-col overflow-hidden">
          <div className="flex items-center gap-2 px-3 py-2.5 border-b border-line bg-[#0084FF] text-white">
            {active && (
              <button type="button" onClick={() => setActiveId(null)} aria-label="Back" className="cursor-pointer"><ChevronLeft className="h-5 w-5" /></button>
            )}
            {active && active.type === 'private' && (
              <Avatar name={convName(active)} src={active.participant?.avatarUrl} size="sm"
                online={Boolean(active.participant?.online)} />
            )}
            <span className="flex-1 min-w-0">
              <span className="block font-semibold text-sm truncate">
                {active ? convName(active) : isBangla ? 'মেসেজ' : 'Messages'}
              </span>
              {active && (
                <span className="flex items-center gap-1 text-[11px] leading-tight opacity-90 truncate">
                  {active.type === 'private' && (
                    <span className={cn('h-2 w-2 rounded-full shrink-0', active.participant?.online ? 'bg-green-400' : 'bg-white/50')} />
                  )}
                  {active.type === 'group'
                    ? `${active.members?.length || 0} ${isBangla ? 'জন সদস্য' : 'members'}`
                    : active.typing
                      ? (isBangla ? 'লিখছেন…' : 'typing…')
                      : presenceLabel(active.participant, isBangla)}
                </span>
              )}
            </span>
            <Link to={ROUTES.MESSAGES} aria-label="Open Messenger" className="opacity-90 hover:opacity-100"><ExternalLink className="h-4 w-4" /></Link>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="cursor-pointer"><X className="h-5 w-5" /></button>
          </div>

          {!active ? (
            <div className="flex-1 overflow-y-auto p-2">
              {conversations.length === 0 && (
                <div className="px-4 py-8 text-center space-y-2">
                  <p className="text-sm font-semibold text-ink">
                    {isBangla ? 'কোনো কথোপকথন নেই' : 'No conversations yet'}
                  </p>
                  <p className="text-xs leading-relaxed text-ink-muted">
                    {mutualRuleText(isBangla)}
                  </p>
                  <Link
                    to={ROUTES.MEMBERS}
                    onClick={() => setOpen(false)}
                    className="inline-block pt-1 text-xs font-semibold text-secondary hover:underline"
                  >
                    {isBangla ? 'সদস্যদের খুঁজুন →' : 'Find members to follow →'}
                  </Link>
                </div>
              )}
              {conversations.map((c) => (
                <button key={c.id} type="button" onClick={() => openChat(c.id)}
                  className="w-full flex items-center gap-3 p-2 rounded-xl hover:bg-surface-muted text-left cursor-pointer">
                  <Avatar name={convName(c)} src={c.participant?.avatarUrl} size="md" online={c.type === 'private' ? Boolean(c.participant?.online) : undefined} />
                  <span className="flex-1 min-w-0">
                    <span className={cn('block text-sm truncate', c.unreadCount ? 'font-bold' : 'font-medium')}>{convName(c)}</span>
                    <span className={cn('block text-xs truncate', c.unreadCount ? 'font-semibold text-ink' : 'text-ink-muted')}>{c.lastMessagePreview || ''}</span>
                    {c.type === 'private' && (
                      <span className={cn('flex items-center gap-1 text-[11px] truncate', c.participant?.online ? 'text-green-600 dark:text-green-400 font-medium' : 'text-ink-muted')}>
                        <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', c.participant?.online ? 'bg-green-500' : 'bg-slate-400')} />
                        {presenceLabel(c.participant, isBangla)}
                      </span>
                    )}
                  </span>
                  {c.unreadCount > 0 && <span className="h-2.5 w-2.5 rounded-full bg-[#0084FF] shrink-0" />}
                </button>
              ))}
            </div>
          ) : (
            <>
              <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 space-y-1.5">
                {(active.messages || []).map((m) => (
                  <div key={m.id} className={cn('flex', m.type === 'system' ? 'justify-center' : m.isMine ? 'justify-end' : 'justify-start')}>
                    {m.type === 'system' ? (
                      <p className="max-w-[90%] rounded-full bg-success/10 px-3 py-1.5 text-center text-xs font-medium text-ink">
                        {m.content}
                      </p>
                    ) : m.attachment ? (
                      <button type="button"
                        onClick={async () => {
                          try {
                            const access = await storageApi.fileAccess(m.attachment.storageFileId);
                            if (access?.authorizedViewUrl) window.open(access.authorizedViewUrl, '_blank', 'noopener,noreferrer');
                          } catch (e) { toast.error(e?.message || (isBangla ? 'ফাইলটি খোলা যায়নি।' : 'Could not open the file.')); }
                        }}
                        className={cn('max-w-[78%] px-3 py-2 rounded-2xl text-sm text-left cursor-pointer flex items-center gap-2',
                          m.isMine ? 'bg-[#0084FF] text-white' : 'bg-surface-muted text-ink')}>
                        {m.type === 'voice' || m.type === 'audio' ? <Mic className="h-4 w-4 shrink-0" /> : <FileText className="h-4 w-4 shrink-0" />}
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{m.type === 'voice' ? (isBangla ? 'ভয়েস বার্তা' : 'Voice message') : m.attachment.name}</span>
                          <span className="block text-[11px] opacity-80">{m.attachment.sizeLabel} • Drive</span>
                        </span>
                      </button>
                    ) : /^(\p{Extended_Pictographic}|\uFE0F|\u200D)+$/u.test((m.content || m.text || '').trim()) ? (
                      <div className="text-4xl leading-none py-0.5" aria-label={m.content || m.text}>{m.content || m.text}</div>
                    ) : (
                      <div className={cn('max-w-[78%] px-3 py-1.5 rounded-2xl text-sm break-words',
                        m.isMine ? 'bg-[#0084FF] text-white' : 'bg-surface-muted text-ink')}>
                        {m.content || m.text || ''}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <div className="relative flex items-center gap-1.5 p-2 border-t border-line">
                <AttachmentControls conversationId={activeId} isBangla={isBangla} compact caption={text.trim()} onSent={() => setText('')} />
                <input value={text} onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && send()}
                  placeholder={isBangla ? 'মেসেজ লিখুন…' : 'Type a message…'}
                  className="flex-1 h-9 px-3 rounded-full border border-line bg-bg text-sm focus:outline-none focus:ring-2 focus:ring-[#0084FF]/40" />
                <button type="button" onClick={send} aria-label="Send" className="h-9 w-9 rounded-full bg-[#0084FF] text-white inline-flex items-center justify-center cursor-pointer">
                  <Send className="h-4 w-4" />
                </button>
              </div>
            </>
          )}
        </div>
      )}

      <button type="button" onClick={() => setOpen((v) => !v)}
        aria-label={isBangla ? 'মেসেঞ্জার খুলুন' : 'Open Messenger'}
        className="relative h-14 w-14 rounded-full bg-[#0084FF] text-white shadow-xl inline-flex items-center justify-center hover:scale-105 active:scale-95 transition-transform cursor-pointer">
        <MessageCircle className="h-7 w-7 fill-current" />
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[22px] h-[22px] px-1 rounded-full bg-red-500 text-white text-[11px] font-bold inline-flex items-center justify-center ring-2 ring-surface">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>
    </div>
  );
}
