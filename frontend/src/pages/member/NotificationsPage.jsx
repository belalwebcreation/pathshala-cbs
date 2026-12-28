import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell,
  BellOff,
  CheckCheck,
  Loader2,
  MessageSquare,
  RefreshCw,
  SlidersHorizontal,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState, LoadingState } from '@/components/common/QueryState';
import { NotificationItem } from '@/components/notifications/NotificationItem';
import { NotificationPreferences } from '@/components/notifications/NotificationPreferences';
import { useMemberStore } from '@/store/useMemberStore';
import { useTranslation } from '@/hooks/useTranslation';
import { cn } from '@/utils/cn';
import {
  NOTIFICATION_FILTERS,
  groupNotifications,
  matchesNotificationFilter,
  notificationFilterDef,
} from '@/utils/notifications';
import { ROUTES } from '@/constants/routes';

export function NotificationsPage() {
  const { isBangla, lang } = useTranslation();
  const notifications = useMemberStore((s) => s.notifications);
  const unreadCount = useMemberStore((s) => s.unreadNotificationCount);
  const meta = useMemberStore((s) => s.notificationsMeta);
  const prefs = useMemberStore((s) => s.notificationPrefs);
  const loadNotifications = useMemberStore((s) => s.loadNotifications);
  const loadMoreNotifications = useMemberStore((s) => s.loadMoreNotifications);
  const refreshNotifications = useMemberStore((s) => s.refreshNotifications);
  const loadNotificationPrefs = useMemberStore((s) => s.loadNotificationPrefs);
  const updatePrefs = useMemberStore((s) => s.updateNotificationPrefs);
  const markRead = useMemberStore((s) => s.markNotificationRead);
  const markUnread = useMemberStore((s) => s.markNotificationUnread);
  const markAllRead = useMemberStore((s) => s.markAllNotificationsRead);
  const deleteNotification = useMemberStore((s) => s.deleteNotification);
  const clearReadNotifications = useMemberStore((s) => s.clearReadNotifications);
  const toggleFollowById = useMemberStore((s) => s.toggleFollowById);
  const navigate = useNavigate();

  const [filter, setFilter] = useState(() => meta.filter || 'all');
  const [showPrefs, setShowPrefs] = useState(false);
  const [prefsLoading, setPrefsLoading] = useState(true);
  const [prefsError, setPrefsError] = useState(null);
  const [followedBackIds, setFollowedBackIds] = useState(() => new Set());
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const sentinelRef = useRef(null);
  const tabRefs = useRef(new Map());

  // First page per tab (shared in-flight request with the session
  // bootstrap; stale tab responses are dropped in the store).
  useEffect(() => {
    loadNotifications({ filter }).catch(() => {});
  }, [filter, loadNotifications]);

  const loadPrefs = useCallback(() => {
    setPrefsLoading(true);
    loadNotificationPrefs()
      .then(() => setPrefsError(null))
      .catch(setPrefsError)
      .finally(() => setPrefsLoading(false));
  }, [loadNotificationPrefs]);

  useEffect(() => {
    loadPrefs();
  }, [loadPrefs]);

  // Keep relative-time labels honest while the page stays open.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, []);

  const visible = useMemo(
    () => notifications.filter((n) => matchesNotificationFilter(n, filter)),
    [notifications, filter]
  );
  const groups = useMemo(() => groupNotifications(visible), [visible]);

  // Infinite scroll; the explicit Load-more button below covers
  // keyboard users and browsers without IntersectionObserver. The
  // sentinel also keeps paging when a legacy backend ignores the
  // type filter and the current view is still empty.
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          loadMoreNotifications().catch(() => {});
        }
      },
      { rootMargin: '600px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [loadMoreNotifications, meta.hasMore, meta.isLoadingMore, meta.loadMoreError, groups.length]);

  const errorToast = (err) =>
    toast.error(
      err?.message ||
        (isBangla ? 'কাজটি করা যায়নি। আবার চেষ্টা করুন।' : 'Something went wrong. Please try again.')
    );

  const handleToggleRead = async (group) => {
    const ids = group.items.map((n) => n.id);
    try {
      if (group.isRead) await markUnread(ids);
      else await markRead(ids);
    } catch (err) {
      errorToast(err);
      throw err;
    }
  };

  const handleDelete = async (group) => {
    try {
      await deleteNotification(group.items.map((n) => n.id));
      toast.success(isBangla ? 'নোটিফিকেশন মুছে ফেলা হয়েছে।' : 'Notification deleted.');
    } catch (err) {
      errorToast(err);
      throw err;
    }
  };

  const handleOpen = (group) => {
    const unreadIds = group.items.filter((n) => !n.isRead).map((n) => n.id);
    if (unreadIds.length > 0) markRead(unreadIds).catch(() => {});
  };

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await refreshNotifications();
      setNow(Date.now());
    } catch (err) {
      errorToast(err);
    } finally {
      setRefreshing(false);
    }
  };

  const onTabKeyDown = (event, index) => {
    let nextIndex = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % NOTIFICATION_FILTERS.length;
    else if (event.key === 'ArrowLeft')
      nextIndex = (index - 1 + NOTIFICATION_FILTERS.length) % NOTIFICATION_FILTERS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = NOTIFICATION_FILTERS.length - 1;
    if (nextIndex == null) return;
    event.preventDefault();
    const next = NOTIFICATION_FILTERS[nextIndex];
    setFilter(next.key);
    tabRefs.current.get(next.key)?.focus();
  };

  const followActions = (group) => {
    const item = group.latest;
    if (item.type === 'follow_back' && item.link) {
      return (
        <div className="mt-3 pl-[54px]">
          <Link to={item.link} onClick={() => handleOpen(group)} className="inline-flex">
            <Button size="sm" variant="primary">
              <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isBangla ? 'চ্যাট করুন' : 'Chat'}</span>
            </Button>
          </Link>
        </div>
      );
    }
    if (item.type === 'follow' && item.actorId && !followedBackIds.has(item.id)) {
      return (
        <div className="mt-3 pl-[54px]">
          <Button
            size="sm"
            variant="primary"
            onClick={async () => {
              try {
                const result = await toggleFollowById(item.actorId, item.actorUsername);
                setFollowedBackIds((prev) => new Set(prev).add(item.id));
                handleOpen(group);
                if (result?.mutual) {
                  toast.success(
                    isBangla
                      ? `🎉 ${item.actorName} এখন আপনার বন্ধু! Messenger-এ চ্যাট খুলে গেছে।`
                      : `🎉 You and ${item.actorName} are now friends! Messenger chat is open.`,
                    result.conversationId
                      ? {
                          action: {
                            label: isBangla ? 'চ্যাট করুন' : 'Chat',
                            onClick: () =>
                              navigate(`${ROUTES.MESSAGES}?conversation=${result.conversationId}`),
                          },
                        }
                      : undefined
                  );
                }
              } catch (err) {
                errorToast(err);
              }
            }}
          >
            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isBangla ? 'ফলো ব্যাক করুন' : 'Follow Back'}</span>
          </Button>
        </div>
      );
    }
    return null;
  };

  const isInitialLoading = meta.isLoading && notifications.length === 0;
  const showError = meta.error && notifications.length === 0 && !meta.isLoading;
  // A filtered view can be empty while older pages still hold matches
  // (legacy backend without type filtering) — keep paging, don't
  // flash the empty state.
  const pagingForMatches =
    !meta.isLoading && groups.length === 0 && meta.hasMore && !meta.loadMoreError;
  const filterDef = notificationFilterDef(filter);

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'নোটিফিকেশন — পাঠশালা CBS' : 'Notifications — Pathshala CBS'}
        </title>
      </Helmet>

      <div className="max-w-3xl space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-ink">
              {isBangla ? 'নোটিফিকেশন' : 'Notifications'}
            </h1>
            {unreadCount > 0 && (
              <Badge tone="danger">
                <span aria-hidden="true">{unreadCount}</span>
                <span className="sr-only">
                  {isBangla ? `${unreadCount}টি অপঠিত` : `${unreadCount} unread`}
                </span>
              </Badge>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={handleRefresh}
              disabled={refreshing || meta.isLoading}
              aria-label={isBangla ? 'নোটিফিকেশন রিফ্রেশ করুন' : 'Refresh notifications'}
              title={isBangla ? 'রিফ্রেশ' : 'Refresh'}
            >
              <RefreshCw
                className={cn('h-3.5 w-3.5', refreshing && 'animate-spin')}
                aria-hidden="true"
              />
            </Button>
            <Button
              size="sm"
              variant="outline"
              aria-expanded={showPrefs}
              aria-controls="notification-preferences"
              onClick={() => setShowPrefs((v) => !v)}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isBangla ? 'পছন্দসমূহ' : 'Preferences'}</span>
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={
                !notifications.some((n) => n.isRead) &&
                !(meta.total != null && meta.total > unreadCount)
              }
              onClick={() => setConfirmClear(true)}
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isBangla ? 'পঠিতগুলো মুছুন' : 'Clear read'}</span>
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={unreadCount === 0}
              onClick={async () => {
                try {
                  await markAllRead();
                  toast.success(
                    isBangla ? 'সব নোটিফিকেশন পঠিত করা হয়েছে।' : 'All marked as read.'
                  );
                } catch (err) {
                  errorToast(err);
                }
              }}
            >
              <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{isBangla ? 'সব পঠিত' : 'Mark all read'}</span>
            </Button>
          </div>
        </div>

        <p className="sr-only" role="status">
          {unreadCount > 0
            ? isBangla
              ? `${unreadCount}টি অপঠিত নোটিফিকেশন`
              : `${unreadCount} unread notifications`
            : isBangla
              ? 'কোনো অপঠিত নোটিফিকেশন নেই'
              : 'No unread notifications'}
        </p>

        {showPrefs && (
          <div id="notification-preferences">
            <NotificationPreferences
              prefs={prefs}
              isBangla={isBangla}
              isLoading={prefsLoading}
              loadError={prefsError}
              onRetryLoad={loadPrefs}
              onToggle={async (key, value) => {
                try {
                  await updatePrefs({ [key]: value });
                } catch (err) {
                  errorToast(err);
                  throw err;
                }
              }}
            />
          </div>
        )}

        {/* Filter tabs */}
        <div
          role="tablist"
          aria-label={isBangla ? 'নোটিফিকেশন ফিল্টার' : 'Notification filters'}
          className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1"
        >
          {NOTIFICATION_FILTERS.map((tab, index) => {
            const selected = filter === tab.key;
            const label = isBangla ? tab.labelBn : tab.labelEn;
            return (
              <button
                key={tab.key}
                ref={(node) => {
                  if (node) tabRefs.current.set(tab.key, node);
                  else tabRefs.current.delete(tab.key);
                }}
                type="button"
                role="tab"
                id={`notification-tab-${tab.key}`}
                aria-selected={selected}
                aria-controls="notification-panel"
                tabIndex={selected ? 0 : -1}
                onClick={() => setFilter(tab.key)}
                onKeyDown={(event) => onTabKeyDown(event, index)}
                className={cn(
                  'shrink-0 cursor-pointer rounded-xl border px-3.5 py-1.5 text-xs font-medium transition-colors sm:text-sm',
                  selected
                    ? 'border-primary bg-primary text-white'
                    : 'border-line bg-surface text-ink-muted hover:text-ink'
                )}
              >
                {label}
                {tab.key === 'unread' && unreadCount > 0 ? ` (${unreadCount})` : ''}
              </button>
            );
          })}
        </div>

        <div
          role="tabpanel"
          id="notification-panel"
          aria-labelledby={`notification-tab-${filter}`}
          aria-busy={meta.isLoading || meta.isLoadingMore}
        >
          {isInitialLoading ? (
            <LoadingState rows={3} />
          ) : showError ? (
            <ErrorState
              error={meta.error}
              onRetry={() => loadNotifications({ filter }).catch(() => {})}
            />
          ) : (
            <>
              {meta.error && notifications.length > 0 && (
                <div
                  role="alert"
                  className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-ink"
                >
                  <span>
                    {isBangla
                      ? 'সর্বশেষ নোটিফিকেশন লোড করা যায়নি।'
                      : 'Could not load the latest notifications.'}
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => loadNotifications({ filter }).catch(() => {})}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    {isBangla ? 'আবার চেষ্টা করুন' : 'Retry'}
                  </Button>
                </div>
              )}

              {groups.length === 0 && !pagingForMatches ? (
                <EmptyState
                  icon={filter === 'unread' ? BellOff : Bell}
                  title={
                    filter === 'unread'
                      ? isBangla
                        ? 'কোনো অপঠিত নোটিফিকেশন নেই'
                        : 'All caught up!'
                      : filter === 'all'
                        ? isBangla
                          ? 'এখনো কোনো নোটিফিকেশন নেই'
                          : 'No notifications yet'
                        : isBangla
                          ? `${filterDef.labelBn} নোটিফিকেশন নেই`
                          : `No ${filterDef.labelEn.toLowerCase()} notifications`
                  }
                  description={
                    isBangla
                      ? 'নতুন প্রতিক্রিয়া, মন্তব্য বা ঘোষণা এলে এখানে দেখা যাবে।'
                      : 'New reactions, replies, and announcements will appear here.'
                  }
                  action={
                    filter !== 'all' ? (
                      <Button size="sm" variant="outline" onClick={() => setFilter('all')}>
                        {isBangla ? 'সবগুলো দেখুন' : 'View all'}
                      </Button>
                    ) : null
                  }
                />
              ) : (
                <ul className="space-y-2.5" aria-label={isBangla ? 'নোটিফিকেশনের তালিকা' : 'Notification list'}>
                  {groups.map((group) => (
                    <NotificationItem
                      key={group.key}
                      group={group}
                      isBangla={isBangla}
                      lang={lang}
                      now={now}
                      onOpen={handleOpen}
                      onToggleRead={handleToggleRead}
                      onDelete={handleDelete}
                      extraActions={followActions(group)}
                    />
                  ))}
                </ul>
              )}

              {/* Infinite-scroll sentinel + explicit fallback */}
              <div ref={sentinelRef} aria-hidden="true" className="h-1" />
              {(meta.isLoadingMore || pagingForMatches) && (
                <p
                  role="status"
                  className="flex items-center justify-center gap-2 py-3 text-sm text-ink-muted"
                >
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  {isBangla ? 'আরও লোড হচ্ছে…' : 'Loading more…'}
                </p>
              )}
              {meta.loadMoreError && !meta.isLoadingMore && (
                <div className="flex justify-center pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => loadMoreNotifications().catch(() => {})}
                  >
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                    {isBangla
                      ? 'আরও লোড করা যায়নি — আবার চেষ্টা করুন'
                      : 'Could not load more — retry'}
                  </Button>
                </div>
              )}
              {meta.hasMore &&
                !meta.isLoadingMore &&
                !meta.loadMoreError &&
                (groups.length > 0 || typeof IntersectionObserver === 'undefined') && (
                <div className="flex justify-center pt-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => loadMoreNotifications().catch(() => {})}
                  >
                    {isBangla ? 'আরও দেখুন' : 'Load more'}
                  </Button>
                </div>
              )}
              {!meta.hasMore && groups.length > 0 && !meta.isLoading && (
                <p className="py-2 text-center text-xs text-ink-muted">
                  {isBangla ? 'সব নোটিফিকেশন দেখা শেষ।' : 'You are all caught up.'}
                </p>
              )}
            </>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={confirmClear}
        title={isBangla ? 'পঠিত নোটিফিকেশন মুছবেন?' : 'Clear read notifications?'}
        description={
          isBangla
            ? 'পঠিত নোটিফিকেশনগুলো স্থায়ীভাবে মুছে যাবে; অপঠিতগুলো থেকে যাবে। এই কাজটি ফেরানো যাবে না।'
            : 'Read notifications will be permanently deleted; unread ones stay. This cannot be undone.'
        }
        confirmLabel={isBangla ? 'পঠিতগুলো মুছুন' : 'Clear read'}
        isLoading={clearing}
        onCancel={() => setConfirmClear(false)}
        onConfirm={async () => {
          setClearing(true);
          try {
            await clearReadNotifications();
            setConfirmClear(false);
            toast.success(
              isBangla ? 'পঠিত নোটিফিকেশন মুছে ফেলা হয়েছে।' : 'Read notifications cleared.'
            );
          } catch (err) {
            errorToast(err);
          } finally {
            setClearing(false);
          }
        }}
      />
    </>
  );
}
