import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AtSign,
  Bell,
  Check,
  Handshake,
  Heart,
  MailOpen,
  Megaphone,
  MessageCircle,
  MessageSquare,
  Reply,
  ShieldAlert,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { Card } from '@/components/common/Card';
import { Avatar } from '@/components/common/Avatar';
import { cn } from '@/utils/cn';
import {
  actorLabel,
  formatAbsoluteTime,
  formatRelativeTime,
} from '@/utils/notifications';

const TYPE_ICON = {
  reaction: { icon: Heart, color: 'text-danger bg-danger/10' },
  comment: { icon: MessageCircle, color: 'text-secondary bg-secondary/10' },
  reply: { icon: Reply, color: 'text-secondary bg-secondary/10' },
  mention: { icon: AtSign, color: 'text-primary bg-primary/10 dark:text-blue-200' },
  follow: { icon: UserPlus, color: 'text-success bg-success/10' },
  follow_back: { icon: Handshake, color: 'text-success bg-success/10' },
  message: { icon: MessageSquare, color: 'text-secondary bg-secondary/10' },
  group_invite: { icon: Users, color: 'text-primary bg-primary/10 dark:text-blue-200' },
  group_update: { icon: Users, color: 'text-primary bg-primary/10 dark:text-blue-200' },
  announcement: { icon: Megaphone, color: 'text-accent-hover bg-accent/20' },
  membership_approved: { icon: UserCheck, color: 'text-success bg-success/10' },
  moderation: { icon: ShieldAlert, color: 'text-warning bg-warning/15' },
};

function AvatarStack({ group, meta }) {
  const Icon = meta.icon;
  const shown = group.actors.slice(0, 3);
  const extra = group.actorTotal - shown.length;
  if (shown.length === 0) {
    return (
      <span
        className={cn(
          'h-10 w-10 shrink-0 rounded-xl inline-flex items-center justify-center',
          meta.color
        )}
      >
        <Icon className="h-4 w-4" aria-hidden="true" />
      </span>
    );
  }
  return (
    <span className="relative shrink-0 inline-flex" aria-hidden="true">
      <span className="flex -space-x-2.5">
        {shown.map((actor, index) => (
          <Avatar
            key={actor.id || `${actor.name}-${index}`}
            src={actor.avatarUrl}
            name={actor.name}
            size="md"
            className="ring-2 ring-surface rounded-full"
          />
        ))}
        {extra > 0 && (
          <span className="relative z-10 h-10 w-10 rounded-full bg-surface-muted text-ink-muted text-[11px] font-semibold inline-flex items-center justify-center ring-2 ring-surface">
            +{extra}
          </span>
        )}
      </span>
      <span
        className={cn(
          'absolute -bottom-1 -right-1 z-20 h-5 w-5 rounded-full inline-flex items-center justify-center ring-2 ring-surface',
          meta.color
        )}
      >
        <Icon className="h-3 w-3" />
      </span>
    </span>
  );
}

/**
 * One display group (single notification, client-merged same
 * type+link rows, or a server-aggregated row). The main area is the
 * link; read/unread/delete are sibling buttons — no nested
 * interactive elements. `extraActions` carries follow-back / chat.
 */
export function NotificationItem({
  group,
  isBangla,
  lang,
  now,
  onOpen,
  onToggleRead,
  onDelete,
  extraActions,
}) {
  const [busyAction, setBusyAction] = useState('');
  const { latest } = group;
  const meta = TYPE_ICON[latest.type] || { icon: Bell, color: 'text-ink-muted bg-surface-muted' };
  const label =
    actorLabel(group, isBangla) ||
    latest.title ||
    (isBangla ? 'পাঠশালা CBS টিম' : 'Pathshala CBS team');
  const predicate = isBangla ? latest.textBn : latest.textEn;
  const isExternal = /^https?:\/\//i.test(latest.link || '');

  const run = async (action, handler) => {
    if (busyAction) return;
    setBusyAction(action);
    try {
      await handler(group);
    } catch {
      // The page surfaces the error toast; optimistic state has
      // already rolled back in the store.
    } finally {
      setBusyAction('');
    }
  };

  const main = (
    <>
      <AvatarStack group={group} meta={meta} />
      <span className="flex-1 min-w-0 block">
        <span className="block text-sm text-ink leading-snug">
          {!group.isRead && (
            <span className="sr-only">{isBangla ? 'অপঠিত: ' : 'Unread: '}</span>
          )}
          {latest.textIsComplete ? (
            predicate
          ) : (
            <>
              <strong className="font-semibold">{label}</strong> {predicate}
            </>
          )}
        </span>
        {latest.snippet && (
          <span className="mt-1.5 block border-l-2 border-line pl-2.5 text-[13px] text-ink-muted leading-snug line-clamp-2">
            {latest.snippet}
          </span>
        )}
        <time
          dateTime={latest.createdAt || undefined}
          title={formatAbsoluteTime(latest.createdAt, lang)}
          className="mt-1 block text-xs text-ink-muted"
        >
          {formatRelativeTime(latest.createdAt, lang, now)}
        </time>
      </span>
    </>
  );

  const mainClass =
    'flex flex-1 min-w-0 items-start gap-3.5 rounded-xl text-left';
  const actionButtonClass =
    'inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';

  return (
    <li>
      <Card
        className={cn(
          'p-4 transition-colors hover:border-secondary/40',
          !group.isRead && 'border-l-4 border-l-secondary bg-secondary/5',
          latest.type === 'follow_back' && 'border-success/40 bg-success/5'
        )}
      >
        <div className="flex items-start gap-2">
          {latest.link ? (
            isExternal ? (
              <a
                href={latest.link}
                target="_blank"
                rel="noreferrer"
                onClick={() => onOpen?.(group)}
                className={mainClass}
              >
                {main}
              </a>
            ) : (
              <Link to={latest.link} onClick={() => onOpen?.(group)} className={mainClass}>
                {main}
              </Link>
            )
          ) : (
            <div className={mainClass}>{main}</div>
          )}

          <div className="flex shrink-0 flex-col items-center gap-1">
            {!group.isRead && (
              <span
                className="h-2.5 w-2.5 rounded-full bg-secondary"
                aria-hidden="true"
              />
            )}
            <button
              type="button"
              className={actionButtonClass}
              disabled={Boolean(busyAction)}
              aria-label={
                group.isRead
                  ? isBangla
                    ? 'অপঠিত হিসেবে চিহ্নিত করুন'
                    : 'Mark as unread'
                  : isBangla
                    ? 'পঠিত হিসেবে চিহ্নিত করুন'
                    : 'Mark as read'
              }
              title={
                group.isRead
                  ? isBangla
                    ? 'অপঠিত করুন'
                    : 'Mark unread'
                  : isBangla
                    ? 'পঠিত করুন'
                    : 'Mark read'
              }
              onClick={() => run('toggle-read', onToggleRead)}
            >
              {group.isRead ? (
                <MailOpen className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Check className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
            <button
              type="button"
              className={cn(actionButtonClass, 'hover:text-danger')}
              disabled={Boolean(busyAction)}
              aria-label={
                group.items.length > 1 || group.actorTotal > 1
                  ? isBangla
                    ? 'এই গ্রুপের নোটিফিকেশন মুছুন'
                    : 'Delete these notifications'
                  : isBangla
                    ? 'নোটিফিকেশন মুছুন'
                    : 'Delete notification'
              }
              title={isBangla ? 'মুছুন' : 'Delete'}
              onClick={() => run('delete', onDelete)}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        {extraActions}
      </Card>
    </li>
  );
}
