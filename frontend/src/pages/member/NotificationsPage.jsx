import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate } from 'react-router-dom';
import {
  AtSign,
  Bell,
  CheckCheck,
  Handshake,
  Heart,
  Megaphone,
  MessageCircle,
  MessageSquare,
  SlidersHorizontal,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Avatar } from '@/components/common/Avatar';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState, LoadingState } from '@/components/common/QueryState';
import { useMemberStore } from '@/store/useMemberStore';
import { useTranslation } from '@/hooks/useTranslation';
import { cn, formatRelativeDate } from '@/utils/cn';
import { ROUTES } from '@/constants/routes';

const TYPE_ICON = {
  reaction: { icon: Heart, color: 'text-danger bg-danger/10' },
  comment: { icon: MessageCircle, color: 'text-secondary bg-secondary/10' },
  mention: { icon: AtSign, color: 'text-primary bg-primary/10 dark:text-blue-200' },
  follow: { icon: UserPlus, color: 'text-success bg-success/10' },
  follow_back: { icon: Handshake, color: 'text-success bg-success/10' },
  announcement: { icon: Megaphone, color: 'text-accent-hover bg-accent/20' },
  message: { icon: MessageSquare, color: 'text-secondary bg-secondary/10' },
};

export function NotificationsPage() {
  const { isBangla, lang } = useTranslation();
  const notifications = useMemberStore((s) => s.notifications);
  const prefs = useMemberStore((s) => s.notificationPrefs);
  const markRead = useMemberStore((s) => s.markNotificationRead);
  const markAllRead = useMemberStore((s) => s.markAllNotificationsRead);
  const updatePrefs = useMemberStore((s) => s.updateNotificationPrefs);
  const loadNotifications = useMemberStore((s) => s.loadNotifications);
  const loadNotificationPrefs = useMemberStore((s) => s.loadNotificationPrefs);
  const toggleFollowById = useMemberStore((s) => s.toggleFollowById);
  const navigate = useNavigate();
  const [followedBackIds, setFollowedBackIds] = useState(() => new Set());
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadNotifications()
      .catch(setError)
      .finally(() => setIsLoading(false));
    loadNotificationPrefs().catch(() => {});
  }, [loadNotifications, loadNotificationPrefs]);

  const [filter, setFilter] = useState('all'); // 'all' | 'unread'
  const [showPrefs, setShowPrefs] = useState(false);

  const unreadCount = notifications.filter((n) => !n.isRead).length;
  const visible =
    filter === 'unread' ? notifications.filter((n) => !n.isRead) : notifications;

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'নোটিফিকেশন — পাঠশালা CBS' : 'Notifications — Pathshala CBS'}
        </title>
      </Helmet>

      <div className="space-y-5 max-w-3xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-ink">
              {isBangla ? 'নোটিফিকেশন' : 'Notifications'}
            </h1>
            {unreadCount > 0 && <Badge tone="danger">{unreadCount}</Badge>}
          </div>

          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setShowPrefs((v) => !v)}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>{isBangla ? 'পছন্দসমূহ' : 'Preferences'}</span>
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={unreadCount === 0}
              onClick={async () => {
                try {
                  await markAllRead();
                  toast.success(isBangla ? 'সব নোটিফিকেশন পঠিত করা হয়েছে।' : 'All marked as read.');
                } catch (err) {
                  toast.error(err?.message || 'Failed.');
                }
              }}
            >
              <CheckCheck className="h-3.5 w-3.5" />
              <span>{isBangla ? 'সব পঠিত' : 'Mark all read'}</span>
            </Button>
          </div>
        </div>

        {/* Preferences panel */}
        {showPrefs && (
          <Card className="p-5 space-y-3 border-secondary/30">
            <h2 className="text-sm font-semibold text-ink">
              {isBangla ? 'নোটিফিকেশন সেটিংস' : 'Notification Preferences'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
              {[
                ['inAppReactions', 'রিঅ্যাকশন অ্যালার্ট', 'Reaction alerts'],
                ['inAppComments', 'মন্তব্য ও রিপ্লাই', 'Comments & replies'],
                ['inAppMessages', 'ব্যক্তিগত বার্তা', 'Private messages'],
                ['inAppAnnouncements', 'কমিউনিটি ঘোষণা', 'Community announcements'],
                ['emailDigest', 'ইমেইল সারাংশ (ঐচ্ছিক)', 'Email digest (optional)'],
              ].map(([key, bn, en]) => (
                <label
                  key={key}
                  className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-bg border border-line cursor-pointer"
                >
                  <span>{isBangla ? bn : en}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(prefs[key])}
                    onChange={(e) => updatePrefs({ [key]: e.target.checked }).catch((err) => toast.error(err?.message || 'Failed.'))}
                    className="h-4 w-4 accent-primary"
                  />
                </label>
              ))}
            </div>
          </Card>
        )}

        {/* Filter pills */}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={cn(
              'px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-medium border cursor-pointer',
              filter === 'all'
                ? 'bg-primary text-white border-primary'
                : 'bg-surface text-ink-muted border-line'
            )}
          >
            {isBangla ? 'সবগুলো' : 'All'}
          </button>
          <button
            type="button"
            onClick={() => setFilter('unread')}
            className={cn(
              'px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-medium border cursor-pointer',
              filter === 'unread'
                ? 'bg-primary text-white border-primary'
                : 'bg-surface text-ink-muted border-line'
            )}
          >
            {isBangla ? `অপঠিত (${unreadCount})` : `Unread (${unreadCount})`}
          </button>
        </div>

        {/* List */}
        {isLoading && notifications.length === 0 ? (
          <LoadingState rows={3} />
        ) : error && notifications.length === 0 ? (
          <ErrorState error={error} onRetry={() => loadNotifications().catch(setError)} />
        ) : visible.length === 0 ? (
          <EmptyState
            icon={Bell}
            title={isBangla ? 'কোনো অপঠিত নোটিফিকেশন নেই' : 'All caught up!'}
            description={
              isBangla
                ? 'নতুন প্রতিক্রিয়া, মন্তব্য বা ঘোষণা এলে এখানে দেখা যাবে।'
                : 'New reactions, replies, and announcements will appear here.'
            }
          />
        ) : (
          <div className="space-y-2.5">
            {visible.map((item) => {
              const meta = TYPE_ICON[item.type] || TYPE_ICON.announcement;
              const Icon = meta.icon;
              const isFollowEvent =
                item.type === 'follow' || item.type === 'follow_back';
              const cardClass = cn(
                'p-4 flex items-start gap-3.5 transition-colors hover:border-secondary/40',
                !item.isRead && 'border-l-4 border-l-secondary bg-secondary/5',
                item.type === 'follow_back' && 'border-success/40 bg-success/5'
              );
              const body = (
                <>
                  {isFollowEvent ? (
                    <span className="relative shrink-0">
                      <Avatar
                        src={item.actorAvatarUrl}
                        name={item.actorName}
                        size="md"
                      />
                      <span
                        className={cn(
                          'absolute -bottom-1 -right-1 h-5 w-5 rounded-full inline-flex items-center justify-center ring-2 ring-surface',
                          meta.color
                        )}
                      >
                        <Icon className="h-3 w-3" aria-hidden="true" />
                      </span>
                    </span>
                  ) : (
                    <span
                      className={cn(
                        'h-10 w-10 shrink-0 rounded-xl inline-flex items-center justify-center',
                        meta.color
                      )}
                    >
                      <Icon className="h-4 w-4" aria-hidden="true" />
                    </span>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-ink leading-snug">
                      <strong className="font-semibold">{item.actorName}</strong>{' '}
                      {isBangla ? item.textBn : item.textEn}
                    </p>
                    <p className="text-xs text-ink-muted mt-1">
                      {formatRelativeDate(item.createdAt, lang)}
                    </p>
                    {item.type === 'follow_back' && item.link && (
                      <Link
                        to={item.link}
                        onClick={() => {
                          if (!item.isRead) markRead(item.id).catch(() => {});
                        }}
                        className="mt-2.5 inline-flex"
                      >
                        <Button size="sm" variant="primary">
                          <MessageSquare className="h-3.5 w-3.5" />
                          <span>{isBangla ? 'চ্যাট করুন' : 'Chat'}</span>
                        </Button>
                      </Link>
                    )}
                    {item.type === 'follow' &&
                      item.actorId &&
                      !followedBackIds.has(item.id) && (
                        <Button
                          size="sm"
                          variant="primary"
                          className="mt-2.5"
                          onClick={async () => {
                            try {
                              const result = await toggleFollowById(
                                item.actorId,
                                item.actorUsername
                              );
                              setFollowedBackIds((prev) =>
                                new Set(prev).add(item.id)
                              );
                              if (!item.isRead) markRead(item.id).catch(() => {});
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
                                            navigate(
                                              `${ROUTES.MESSAGES}?conversation=${result.conversationId}`
                                            ),
                                        },
                                      }
                                    : undefined
                                );
                              }
                            } catch (err) {
                              toast.error(err?.message || 'Failed.');
                            }
                          }}
                        >
                          <UserCheck className="h-3.5 w-3.5" />
                          <span>{isBangla ? 'ফলো ব্যাক করুন' : 'Follow Back'}</span>
                        </Button>
                      )}
                  </div>
                  {!item.isRead && (
                    <span
                      className="h-2.5 w-2.5 rounded-full bg-secondary shrink-0 mt-2"
                      aria-label="Unread"
                    />
                  )}
                </>
              );
              // Follow events carry their own action buttons, so the card
              // itself is not a link (no nested interactive elements).
              return isFollowEvent ? (
                <Card key={item.id} className={cardClass}>
                  {body}
                </Card>
              ) : (
                <Link
                  key={item.id}
                  to={item.link || '#'}
                  onClick={() => { if (!item.isRead) markRead(item.id).catch(() => {}); }}
                  className="block"
                >
                  <Card className={cardClass}>{body}</Card>
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
