import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { Bell, CheckCheck, Loader2, X } from 'lucide-react';
import { useMemberStore } from '@/store/useMemberStore';
import { useTranslation } from '@/hooks/useTranslation';
import { NotificationItem } from './NotificationItem';
import { FollowNotificationAction } from './FollowNotificationAction';
import { groupNotifications } from '@/utils/notifications';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';

export function NotificationPanel() {
  const { isBangla, lang } = useTranslation();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState('all');
  const btnRef = useRef(null); const panelRef = useRef(null);
  const location = useLocation();
  const notifications = useMemberStore((s) => s.notifications);
  const unread = useMemberStore((s) => s.unreadNotificationCount);
  const meta = useMemberStore((s) => s.notificationsMeta);
  const load = useMemberStore((s) => s.loadNotifications);
  const loadMore = useMemberStore((s) => s.loadMoreNotifications);
  const markRead = useMemberStore((s) => s.markNotificationRead);
  const markUnread = useMemberStore((s) => s.markNotificationUnread);
  const markAll = useMemberStore((s) => s.markAllNotificationsRead);
  const remove = useMemberStore((s) => s.deleteNotification);

  useEffect(() => { setOpen(false); }, [location.pathname]);
  useEffect(() => {
    if (!open) return undefined;
    load({ filter: 'all' }).catch(() => {});
    const key = (e) => e.key === 'Escape' && setOpen(false);
    const click = (e) => { if (!btnRef.current?.contains(e.target) && !panelRef.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('keydown', key); document.addEventListener('mousedown', click);
    return () => { document.removeEventListener('keydown', key); document.removeEventListener('mousedown', click); };
  }, [open, load]);

  const groups = useMemo(() => groupNotifications(tab === 'unread' ? notifications.filter((n) => !n.isRead) : notifications), [notifications, tab]);
  const openGroup = (g) => { const ids = g.items.filter((n) => !n.isRead).map((n) => n.id); if (ids.length) markRead(ids).catch(() => {}); };

  return (
    <div ref={btnRef} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} aria-haspopup="dialog"
        aria-label={unread ? `${isBangla ? 'নোটিফিকেশন' : 'Notifications'} (${unread})` : (isBangla ? 'নোটিফিকেশন' : 'Notifications')}
        className={cn('relative inline-flex h-9 w-9 items-center justify-center rounded-full transition-colors cursor-pointer', open ? 'bg-primary text-white' : 'bg-surface-muted text-ink hover:bg-line/60')}>
        <Bell className="h-[18px] w-[18px]" />
        {unread > 0 && <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold inline-flex items-center justify-center ring-2 ring-surface">{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && createPortal(
        <div ref={panelRef} role="dialog" aria-label={isBangla ? 'নোটিফিকেশন' : 'Notifications'}
          className="fixed right-0 top-16 w-[min(100vw,400px)] h-[calc(100dvh-144px)] sm:h-[min(calc(100dvh-148px),640px)] sm:top-[68px] sm:right-2 z-[90] rounded-none sm:rounded-2xl border border-line bg-surface shadow-2xl flex flex-col overflow-hidden animate-in fade-in slide-in-from-top-1 duration-150">
          <div className="flex items-center gap-1 px-4 pt-3.5 pb-2">
            <h2 className="flex-1 text-[22px] font-bold text-ink">{isBangla ? 'নোটিফিকেশন' : 'Notifications'}</h2>
            {unread > 0 && <button type="button" onClick={() => markAll().catch(() => {})} className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline cursor-pointer"><CheckCheck className="h-4 w-4" />{isBangla ? 'সব পঠিত' : 'Mark all read'}</button>}
            <button type="button" onClick={() => setOpen(false)} aria-label="Close" className="h-8 w-8 rounded-full inline-flex items-center justify-center text-ink-muted hover:bg-surface-muted cursor-pointer sm:hidden"><X className="h-5 w-5" /></button>
          </div>
          <div className="flex gap-1 px-3 pb-2">
            {[['all', isBangla ? 'সব' : 'All'], ['unread', `${isBangla ? 'অপঠিত' : 'Unread'}${unread ? ` (${unread})` : ''}`]].map(([k, label]) => (
              <button key={k} type="button" onClick={() => setTab(k)} className={cn('px-3.5 h-8 rounded-full text-sm font-semibold cursor-pointer', tab === k ? 'bg-primary/15 text-primary' : 'text-ink-muted hover:bg-surface-muted')}>{label}</button>
            ))}
          </div>
          <div className="flex-1 overflow-y-auto px-2 pb-2 min-h-[180px]">
            {meta.isLoading && !notifications.length ? <p className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-ink-muted" /></p>
            : groups.length === 0 ? <p className="px-4 py-10 text-center text-sm text-ink-muted">{isBangla ? 'কোনো নোটিফিকেশন নেই' : 'No notifications'}</p>
            : <ul className="space-y-2">{groups.map((g) => (
                <NotificationItem key={g.key} group={g} isBangla={isBangla} lang={lang} now={Date.now()}
                  onOpen={openGroup}
                  onToggleRead={async (grp) => { const ids = grp.items.map((n) => n.id); if (grp.isRead) await markUnread(ids); else await markRead(ids); }}
                  onDelete={async (grp) => remove(grp.items.map((n) => n.id))}
                  extraActions={<FollowNotificationAction item={g.latest} isBangla={isBangla} onOpen={() => openGroup(g)} />} />
              ))}</ul>}
            {meta.hasMore && <button type="button" disabled={meta.isLoadingMore} onClick={() => loadMore().catch(() => {})} className="w-full py-3 text-sm font-semibold text-primary hover:underline cursor-pointer disabled:opacity-50">{meta.isLoadingMore ? '…' : (isBangla ? 'আরও দেখুন' : 'Load more')}</button>}
          </div>
          <Link to={ROUTES.NOTIFICATIONS} onClick={() => setOpen(false)} className="block border-t border-line py-3 text-center text-sm font-semibold text-primary hover:bg-surface-muted">{isBangla ? 'সব নোটিফিকেশন দেখুন' : 'See all notifications'}</Link>
        </div>, document.body)}
    </div>
  );
}
