import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { BellOff, MessageCircle, MoreHorizontal, Search, SquarePen, X } from 'lucide-react';
import { Avatar } from '@/components/common/Avatar';
import { useMessagingStore } from '@/store/useMessagingStore';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';

const BN = '০১২৩৪৫৬৭৮৯';
const bn = (n) => String(n).replace(/\d/g, (d) => BN[d]);

function convName(c) {
  return c.name || c.title || c.participant?.fullName || 'Chat';
}

function timeLabel(iso, isBangla) {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  const mins = Math.floor((Date.now() - t) / 60000);
  if (mins < 1) return isBangla ? 'এখনই' : 'now';
  if (mins < 60) return isBangla ? `${bn(mins)}মি` : `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return isBangla ? `${bn(hours)}ঘ` : `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return isBangla ? `${bn(days)}দি` : `${days}d`;
  return new Date(iso).toLocaleDateString(isBangla ? 'bn-BD' : 'en-GB', { day: 'numeric', month: 'short' });
}

/** Top-bar Messenger button + Facebook-style right chat list panel. */
export function MessengerPanel() {
  const { isBangla } = useTranslation();
  const conversations = useMessagingStore((s) => s.conversations);
  const loadConversations = useMessagingStore((s) => s.loadConversations);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('all');
  const [query, setQuery] = useState('');
  const panelRef = useRef(null);
  const dropdownRef = useRef(null);

  const unread = conversations.reduce((n, c) => n + (c.unreadCount || 0), 0);

  useEffect(() => { loadConversations().catch(() => {}); }, [loadConversations]);
  useEffect(() => {
    if (!open) return undefined;
    loadConversations().catch(() => {});
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    const onClick = (e) => {
      const insideButton = panelRef.current?.contains(e.target);
      const insideDropdown = dropdownRef.current?.contains(e.target);
      if (!insideButton && !insideDropdown) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onClick);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onClick);
    };
  }, [open, loadConversations]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...conversations]
      .sort((a, b) => new Date(b.lastMessageAt || 0) - new Date(a.lastMessageAt || 0))
      .filter((c) => (tab === 'unread' ? c.unreadCount > 0 : tab === 'groups' ? c.type === 'group' : true))
      .filter((c) => !q || convName(c).toLowerCase().includes(q) || (c.lastMessagePreview || '').toLowerCase().includes(q));
  }, [conversations, tab, query]);

  const openChat = (id) => {
    setOpen(false);
    window.dispatchEvent(new CustomEvent('pathshala:open-chat', { detail: { id } }));
  };

  const tabs = [
    ['all', isBangla ? 'সব' : 'All'],
    ['unread', isBangla ? 'অপঠিত' : 'Unread'],
    ['groups', isBangla ? 'গ্রুপ' : 'Groups'],
  ];

  return (
    <div ref={panelRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={isBangla ? 'মেসেঞ্জার' : 'Messenger'}
        aria-expanded={open}
        className={cn(
          'relative inline-flex h-9 w-9 items-center justify-center rounded-full transition-colors cursor-pointer',
          open ? 'bg-[#0084FF] text-white' : 'bg-surface-muted text-ink hover:bg-line/60'
        )}
      >
        <MessageCircle className="h-[18px] w-[18px] fill-current" />
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold inline-flex items-center justify-center leading-none ring-2 ring-surface">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </button>

      {open && createPortal(
        // Portal to <body>: the panel lives in the sticky header (z-40 stacking
        // context), so an in-header z-index could never rise above the chat
        // dock (z-80) and dock windows covered the chat list. At body level
        // z-[90] sits above the dock; height stops ~80px short of the bottom
        // so the dock composer area stays visible below the panel.
        <div ref={dropdownRef} className="fixed right-0 top-16 w-[min(100vw,380px)] h-[calc(100dvh-144px)] sm:h-[min(calc(100dvh-148px),640px)] sm:top-[68px] sm:right-2 z-[90] rounded-none sm:rounded-2xl border border-r-0 sm:border-r border-line bg-surface shadow-2xl flex flex-col overflow-hidden animate-in fade-in slide-in-from-top-1 duration-150">
          <div className="flex items-center gap-1 px-4 pt-3.5 pb-2">
            <h2 className="flex-1 text-[22px] font-bold tracking-tight text-ink">
              {isBangla ? 'চ্যাট' : 'Chats'}
            </h2>
            <button type="button" aria-label="Options" className="h-8 w-8 rounded-full inline-flex items-center justify-center text-ink-muted hover:bg-surface-muted cursor-pointer">
              <MoreHorizontal className="h-5 w-5" />
            </button>
            <Link to={ROUTES.MESSAGES} onClick={() => setOpen(false)} aria-label={isBangla ? 'নতুন মেসেজ' : 'New message'}
              className="h-8 w-8 rounded-full inline-flex items-center justify-center text-ink-muted hover:bg-surface-muted">
              <SquarePen className="h-[18px] w-[18px]" />
            </Link>
            <button type="button" onClick={() => setOpen(false)} aria-label="Close"
              className="h-8 w-8 rounded-full inline-flex items-center justify-center text-ink-muted hover:bg-surface-muted cursor-pointer sm:hidden">
              <X className="h-5 w-5" />
            </button>
          </div>

          <div className="px-3 pb-2">
            <label className="relative block">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted pointer-events-none" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={isBangla ? 'মেসেঞ্জারে খুঁজুন' : 'Search Messenger'}
                className="w-full h-9 pl-9 pr-3 rounded-full bg-surface-muted text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-[#0084FF]/40"
              />
            </label>
          </div>

          <div className="flex gap-1 px-3 pb-2">
            {tabs.map(([key, label]) => (
              <button key={key} type="button" onClick={() => setTab(key)}
                className={cn(
                  'px-3.5 h-8 rounded-full text-sm font-semibold transition-colors cursor-pointer',
                  tab === key ? 'bg-[#0084FF]/15 text-[#0084FF]' : 'text-ink-muted hover:bg-surface-muted'
                )}>
                {label}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto px-1.5 pb-1.5 min-h-[180px]">
            {filtered.length === 0 && (
              <p className="px-4 py-10 text-center text-sm text-ink-muted">
                {isBangla ? 'কোনো চ্যাট পাওয়া যায়নি' : 'No chats found'}
              </p>
            )}
            {filtered.map((c) => {
              const lastMine = c.messages?.[c.messages.length - 1]?.isMine;
              const seen = lastMine && c.messages[c.messages.length - 1]?.status === 'read';
              return (
                <button key={c.id} type="button" onClick={() => openChat(c.id)}
                  className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-surface-muted text-left transition-colors cursor-pointer">
                  <Avatar
                    name={convName(c)}
                    src={c.type === 'group' ? c.avatarUrl : c.participant?.avatarUrl}
                    size="lg"
                    online={c.type === 'private' ? Boolean(c.participant?.online) : undefined}
                  />
                  <span className="flex-1 min-w-0">
                    <span className={cn('block text-[15px] leading-tight truncate text-ink', c.unreadCount ? 'font-bold' : 'font-medium')}>
                      {convName(c)}
                    </span>
                    <span className={cn('flex items-center gap-1 text-[13px] leading-tight mt-0.5', c.unreadCount ? 'font-semibold text-ink' : 'text-ink-muted')}>
                      <span className="truncate">
                        {c.typing
                          ? (isBangla ? 'লিখছেন…' : 'typing…')
                          : `${lastMine ? (isBangla ? 'আপনি: ' : 'You: ') : ''}${c.lastMessagePreview || ''}`}
                      </span>
                      {c.lastMessageAt && <span className="shrink-0">· {timeLabel(c.lastMessageAt, isBangla)}</span>}
                    </span>
                  </span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {c.isMuted && <BellOff className="h-4 w-4 text-ink-muted" />}
                    {c.unreadCount > 0 ? (
                      <span className="h-3 w-3 rounded-full bg-[#0084FF]" />
                    ) : seen && c.participant ? (
                      <Avatar name={convName(c)} src={c.participant.avatarUrl} size="xs" />
                    ) : null}
                  </span>
                </button>
              );
            })}
          </div>

          <Link to={ROUTES.MESSAGES} onClick={() => setOpen(false)}
            className="block border-t border-line py-3 text-center text-sm font-semibold text-[#0084FF] hover:bg-surface-muted transition-colors">
            {isBangla ? 'সব Messenger-এ দেখুন' : 'See all in Messenger'}
          </Link>
        </div>,
        document.body
      )}
    </div>
  );
}
