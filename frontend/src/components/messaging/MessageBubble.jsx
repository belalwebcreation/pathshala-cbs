import { memo, useState } from 'react';
import {
  Check,
  CheckCheck,
  Clock,
  FileText,
  Forward,
  HardDrive,
  Pause,
  Pencil,
  Play,
  Reply,
  SmilePlus,
  Trash2,
} from 'lucide-react';
import { useTranslation } from '@/hooks/useTranslation';
import { Avatar } from '@/components/common/Avatar';
import { InlineAttachment } from './InlineMedia';
import { cn, formatRelativeDate } from '@/utils/cn';

const QUICK_EMOJIS = ['❤️', '👍', '😂', '😮', '😢', '💡'];

function StatusIcon({ status }) {
  if (status === 'sending') return <Clock className="h-3 w-3 opacity-70" aria-label="Sending" />;
  if (status === 'sent') return <Check className="h-3.5 w-3.5 opacity-80" aria-label="Sent" />;
  if (status === 'delivered')
    return <CheckCheck className="h-3.5 w-3.5 opacity-80" aria-label="Delivered" />;
  if (status === 'read')
    return <CheckCheck className="h-3.5 w-3.5 text-accent" aria-label="Read" />;
  return null;
}

export const MessageBubble = memo(function MessageBubble({
  message,
  isMine,
  showSenderName,
  groupPosition = 'single',
  showAvatar = true,
  onReply,
  onReact,
  onEdit,
  onDelete,
  onForward,
  onRetry,
}) {
  const { isBangla, lang } = useTranslation();
  const [showReactions, setShowReactions] = useState(false);


  if (message.type === 'system') {
    return (
      <div className="msg-pop flex w-full justify-center px-2">
        <p className="max-w-[90%] rounded-full bg-success/10 px-4 py-1.5 text-center text-xs font-medium text-ink">
          {message.content}
        </p>
      </div>
    );
  }

  return (
    <div className={cn('group msg-pop flex w-full', isMine ? 'justify-end' : 'justify-start')}>
     <div className={cn('flex max-w-[85%] sm:max-w-[72%] flex-col', isMine ? 'items-end' : 'items-start')}>
      {showSenderName && !isMine && (groupPosition === 'single' || groupPosition === 'first') && (
        <span className="text-[11px] font-medium text-ink-muted ml-11 mb-0.5">
          {message.senderName}
        </span>
      )}
      <div className="flex items-end gap-1.5">
      {!isMine && (showAvatar ? (
        <Avatar name={message.senderName} src={message.senderAvatarUrl} size="sm" className="[&>span]:h-7 [&>span]:w-7 [&>span]:text-[10px]" />
      ) : (
        <span className="w-7 shrink-0" aria-hidden="true" />
      ))}

      <div className={cn('relative flex items-center gap-1.5', isMine && 'flex-row-reverse')}>
        {/* Bubble body (Messenger-style smooth rounded pills with Pathshala gradient) */}
        <div
          className={cn(
            'relative px-3.5 py-2 space-y-2 text-[15px]',
            isMine
              ? cn('bg-[#0084FF] text-white',
                  groupPosition === 'single' && 'rounded-[18px]',
                  groupPosition === 'first' && 'rounded-[18px] rounded-br-[4px]',
                  groupPosition === 'middle' && 'rounded-[18px] rounded-r-[4px]',
                  groupPosition === 'last' && 'rounded-[18px] rounded-tr-[4px]')
              : cn('bg-[#E4E6EB] text-[#050505] dark:bg-[#3E4042] dark:text-[#E4E6EB]',
                  groupPosition === 'single' && 'rounded-[18px]',
                  groupPosition === 'first' && 'rounded-[18px] rounded-bl-[4px]',
                  groupPosition === 'middle' && 'rounded-[18px] rounded-l-[4px]',
                  groupPosition === 'last' && 'rounded-[18px] rounded-tl-[4px]')
          )}
        >
          {/* Reply quote */}
          {message.replyTo && typeof message.replyTo === 'object' && (
            <div
              className={cn(
                'rounded-xl px-2.5 py-1.5 text-xs border-l-2',
                isMine
                  ? 'bg-white/15 border-accent text-blue-50'
                  : 'bg-surface-muted border-secondary text-ink-muted'
              )}
            >
              <p className="font-semibold">{message.replyTo.senderName}</p>
              <p className="truncate max-w-[220px]">{message.replyTo.content}</p>
            </div>
          )}

          {message.attachment && message.type !== 'text' && (
            <InlineAttachment message={message} isMine={isMine} isBangla={isBangla} />
          )}

          {/* Text content */}
          {message.deletedForAll ? (
            <p className="text-sm italic opacity-75">
              {isBangla ? 'বার্তাটি মুছে ফেলা হয়েছে' : 'This message was deleted'}
            </p>
          ) : (
            message.type !== 'voice' &&
            message.type !== 'audio' &&
            message.content && (
              <p className="leading-snug whitespace-pre-wrap break-words" title={new Date(message.createdAt).toLocaleString()}>
                {message.content}
              </p>
            )
          )}

          {/* Meta line */}
          {(groupPosition === 'single' || groupPosition === 'last' || message.edited) && (
          <div
            className={cn(
              'flex items-center justify-end gap-1 text-[10px] leading-none pt-0.5',
              isMine ? 'text-blue-100' : 'text-ink-muted'
            )}
          >
            {message.status === 'failed' && onRetry && (
              <button type="button" onClick={() => onRetry(message)} className="underline cursor-pointer">
                {isBangla ? 'আবার পাঠান' : 'Retry'}
              </button>
            )}
            {message.edited && <span>{isBangla ? 'সম্পাদিত' : 'edited'}</span>}
            <span>{formatRelativeDate(message.createdAt, lang)}</span>
            {isMine && <StatusIcon status={message.status} />}
          </div>
          )}
        </div>

        {/* Floating hover action toolbar (Messenger style) */}
        <div className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-0.5 relative">
          <button
            type="button"
            onClick={() => setShowReactions((v) => !v)}
            aria-label="React"
            className="h-7 w-7 rounded-full hover:bg-surface-muted text-ink-muted hover:text-ink inline-flex items-center justify-center cursor-pointer"
          >
            <SmilePlus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onReply(message)}
            aria-label="Reply"
            className="h-7 w-7 rounded-full hover:bg-surface-muted text-ink-muted hover:text-ink inline-flex items-center justify-center cursor-pointer"
          >
            <Reply className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onForward(message)}
            aria-label="Forward"
            className="h-7 w-7 rounded-full hover:bg-surface-muted text-ink-muted hover:text-ink inline-flex items-center justify-center cursor-pointer"
          >
            <Forward className="h-3.5 w-3.5" />
          </button>
          {isMine && message.type === 'text' && (
            <button
              type="button"
              onClick={() => onEdit(message)}
              aria-label="Edit"
              className="h-7 w-7 rounded-full hover:bg-surface-muted text-ink-muted hover:text-ink inline-flex items-center justify-center cursor-pointer"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
          )}
          {isMine && (
            <button
              type="button"
              onClick={() => onDelete(message)}
              aria-label="Delete"
              className="h-7 w-7 rounded-full hover:bg-danger/10 text-ink-muted hover:text-danger inline-flex items-center justify-center cursor-pointer"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}

          {showReactions && (
            <div
              onMouseLeave={() => setShowReactions(false)}
              className={cn(
                'absolute bottom-full mb-1.5 z-30 flex items-center gap-0.5 px-2 py-1 rounded-full bg-surface border border-line shadow-lg',
                isMine ? 'right-0' : 'left-0'
              )}
            >
              {QUICK_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    onReact(message.id, emoji);
                    setShowReactions(false);
                  }}
                  className="h-7 w-7 rounded-full hover:bg-surface-muted hover:scale-125 transition-transform text-sm cursor-pointer"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      </div>
      {/* Overlapping reaction pills */}
      {message.reactions?.length > 0 && (
        <div
          className={cn(
            'flex items-center gap-0.5 -mt-2 relative z-10 px-1.5 py-0.5 rounded-full bg-surface shadow-md text-[13px] leading-none',
            isMine ? 'mr-2' : 'ml-9'
          )}
        >
          {message.reactions.map((r, i) => (
            <span key={`${r.emoji}-${i}`}>{r.emoji}</span>
          ))}
        </div>
      )}
     </div>
    </div>
  );
});
