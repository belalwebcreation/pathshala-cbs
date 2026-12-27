import { useState } from 'react';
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
import { toast } from 'sonner';
import { useTranslation } from '@/hooks/useTranslation';
import { storageApi } from '@/services/api';
import { Avatar } from '@/components/common/Avatar';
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

function VoiceMessageBar({ attachment, isMine, onOpen }) {
  const [playing, setPlaying] = useState(false);

  return (
    <div
      className={cn(
        'flex items-center gap-2.5 min-w-[210px] py-1',
        isMine ? 'text-white' : 'text-ink'
      )}
    >
      <button
        type="button"
        onClick={() => { setPlaying((v) => !v); onOpen?.(); }}
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
        className={cn(
          'h-8 w-8 rounded-full inline-flex items-center justify-center shrink-0 cursor-pointer',
          isMine ? 'bg-white/20 hover:bg-white/30' : 'bg-primary text-white'
        )}
      >
        {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5 ml-0.5" />}
      </button>
      <div className="flex-1 flex items-center gap-[3px] h-6" aria-hidden="true">
        {[40, 70, 50, 90, 60, 100, 45, 75, 55, 85, 40, 65, 80, 50, 70].map((h, i) => (
          <span
            key={i}
            className={cn(
              'flex-1 rounded-full transition-all',
              isMine ? 'bg-white/75' : 'bg-secondary/70',
              playing && i % 2 === 0 && 'opacity-50'
            )}
            style={{ height: `${h}%` }}
          />
        ))}
      </div>
      <span className="text-[11px] font-medium shrink-0 opacity-85">
        {attachment?.durationLabel || '0:30'}
      </span>
    </div>
  );
}

export function MessageBubble({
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
}) {
  const { isBangla, lang } = useTranslation();
  const [showReactions, setShowReactions] = useState(false);

  const openAttachment = async () => {
    const fileId = message.attachment?.storageFileId;
    if (!fileId) return;
    try {
      const access = await storageApi.fileAccess(fileId);
      if (access?.authorizedViewUrl) {
        window.open(access.authorizedViewUrl, '_blank', 'noopener,noreferrer');
      }
    } catch (error) {
      toast.error(error?.message || (isBangla ? 'ফাইলটি খোলা যায়নি।' : 'Could not open the file.'));
    }
  };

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
        <Avatar name={message.senderName} size="sm" className="[&>span]:h-7 [&>span]:w-7 [&>span]:text-[10px]" />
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

          {/* Media Attachment */}
          {message.type === 'image' && message.attachment?.previewUrl && (
            <div className="space-y-1.5">
              <img
                src={message.attachment.previewUrl}
                alt={message.attachment.name}
                loading="lazy"
                className="rounded-2xl max-h-60 w-full object-cover border border-black/10"
              />
              <span
                className={cn(
                  'inline-flex items-center gap-1 text-[10px] opacity-85',
                  isMine ? 'text-blue-100' : 'text-ink-muted'
                )}
              >
                <HardDrive className="h-3 w-3" />
                {isBangla ? 'Google Drive (প্রাইভেট)' : 'Google Drive (Private)'}
              </span>
            </div>
          )}

          {message.type !== 'text' && message.type !== 'voice' && message.attachment && !message.attachment.previewUrl && (
            <button
              type="button"
              onClick={openAttachment}
              className={cn(
                'flex items-center gap-3 rounded-xl p-2.5 border text-left cursor-pointer',
                isMine
                  ? 'bg-white/15 border-white/20'
                  : 'bg-surface-muted border-line'
              )}
            >
              <span
                className={cn(
                  'h-9 w-9 rounded-lg inline-flex items-center justify-center shrink-0',
                  isMine ? 'bg-white/20 text-white' : 'bg-secondary/15 text-secondary'
                )}
              >
                <FileText className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold truncate max-w-[180px]">
                  {message.attachment.name}
                </p>
                <p className="text-[10px] opacity-80 inline-flex items-center gap-1">
                  <HardDrive className="h-2.5 w-2.5" />
                  {message.attachment.sizeLabel} • Drive Private
                </p>
              </div>
            </button>
          )}

          {(message.type === 'voice' || message.type === 'audio') && (
            <VoiceMessageBar attachment={message.attachment} isMine={isMine} onOpen={openAttachment} />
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
}
