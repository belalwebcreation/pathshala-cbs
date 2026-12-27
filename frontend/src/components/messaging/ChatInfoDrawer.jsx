import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Archive,
  Bell,
  BellOff,
  FileText,
  HardDrive,
  Image as ImageIcon,
  Mic,
  Pin,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import { Avatar } from '@/components/common/Avatar';
import { Badge } from '@/components/common/Badge';
import { toast } from 'sonner';
import { useTranslation } from '@/hooks/useTranslation';
import { storageApi } from '@/services/api';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';

export function ChatInfoDrawer({
  conversation,
  storageConnected,
  onToggleFlag,
  onClose,
}) {
  const { isBangla } = useTranslation();
  const [mediaTab, setMediaTab] = useState('media');

  if (!conversation) return null;

  const title =
    conversation.type === 'group' ? conversation.name : conversation.participant?.fullName || 'সদস্য';

  const mediaItems = (conversation.messages || []).filter(
    (m) => (m.type === 'image' || m.type === 'video') && m.attachment
  );
  const fileItems = (conversation.messages || []).filter(
    (m) => m.type === 'document' && m.attachment
  );
  const voiceItems = (conversation.messages || []).filter(
    (m) => (m.type === 'voice' || m.type === 'audio') && m.attachment
  );

  const openAttachment = async (message) => {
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

  return (
    <aside className="msg-scroll flex flex-col h-full bg-surface border-l border-line overflow-y-auto">
      <div className="p-4 flex items-center justify-between border-b border-line lg:hidden">
        <span className="font-semibold text-sm text-ink">
          {isBangla ? 'চ্যাট তথ্য' : 'Chat Details'}
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close drawer"
          className="h-8 w-8 rounded-full hover:bg-surface-muted inline-flex items-center justify-center cursor-pointer"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Top centered profile (Messenger feel) */}
      <div className="p-6 text-center space-y-3 border-b border-line">
        <Avatar
          name={title}
          size="xl"
          online={conversation.type === 'private' ? conversation.participant?.online : undefined}
          className="mx-auto"
        />
        <div>
          <h2 className="text-base font-bold text-ink">{title}</h2>
          <p className="text-xs text-ink-muted mt-0.5">
            {conversation.type === 'group'
              ? `${(conversation.members || []).length} ${isBangla ? 'জন সদস্য' : 'members'}`
              : conversation.participant?.online
                ? isBangla
                  ? 'এখন সক্রিয়'
                  : 'Active now'
                : isBangla
                  ? 'অফলাইন'
                  : 'Offline'}
          </p>
        </div>

        {/* Quick round action icons */}
        <div className="flex items-center justify-center gap-4 pt-2">
          {conversation.type === 'private' && (
            <Link
              to={`/members/${conversation.participant?.username || ''}`}
              className="flex flex-col items-center gap-1 text-[11px] text-ink-muted hover:text-ink"
            >
              <span className="h-9 w-9 rounded-full bg-surface-muted inline-flex items-center justify-center">
                <User className="h-4 w-4" />
              </span>
              <span>{isBangla ? 'প্রোফাইল' : 'Profile'}</span>
            </Link>
          )}

          <button
            type="button"
            onClick={() => onToggleFlag(conversation.id, 'isMuted').catch(() => {})}
            className="flex flex-col items-center gap-1 text-[11px] text-ink-muted hover:text-ink cursor-pointer"
          >
            <span
              className={cn(
                'h-9 w-9 rounded-full inline-flex items-center justify-center',
                conversation.isMuted ? 'bg-warning/20 text-warning' : 'bg-surface-muted'
              )}
            >
              {conversation.isMuted ? <BellOff className="h-4 w-4" /> : <Bell className="h-4 w-4" />}
            </span>
            <span>{conversation.isMuted ? (isBangla ? 'মিউট' : 'Muted') : (isBangla ? 'সাইলেন্ট' : 'Mute')}</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleFlag(conversation.id, 'isPinned').catch(() => {})}
            className="flex flex-col items-center gap-1 text-[11px] text-ink-muted hover:text-ink cursor-pointer"
          >
            <span
              className={cn(
                'h-9 w-9 rounded-full inline-flex items-center justify-center',
                conversation.isPinned ? 'bg-accent/20 text-accent-hover' : 'bg-surface-muted'
              )}
            >
              <Pin className="h-4 w-4" />
            </span>
            <span>{isBangla ? 'পিন' : 'Pin'}</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleFlag(conversation.id, 'isArchived').catch(() => {})}
            className="flex flex-col items-center gap-1 text-[11px] text-ink-muted hover:text-ink cursor-pointer"
          >
            <span
              className={cn(
                'h-9 w-9 rounded-full inline-flex items-center justify-center',
                conversation.isArchived ? 'bg-primary text-white' : 'bg-surface-muted'
              )}
            >
              <Archive className="h-4 w-4" />
            </span>
            <span>{isBangla ? 'আর্কাইভ' : 'Archive'}</span>
          </button>
        </div>
      </div>

      {/* WhatsApp-style Drive Storage Status Banner */}
      <div className="p-4 border-b border-line space-y-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-ink">
          <HardDrive className={cn('h-4 w-4', storageConnected ? 'text-success' : 'text-warning')} />
          <span>{isBangla ? 'Google Drive মিডিয়া স্টোরেজ' : 'Google Drive Media Storage'}</span>
        </div>
        <p className="text-[11px] text-ink-muted leading-relaxed">
          {storageConnected
            ? isBangla
              ? 'ব্যক্তিগত Drive সংযুক্ত (প্রাইভেট drive.file স্কোপ)। কোনো ফাইল পাবলিক হয় না।'
              : 'Personal Drive connected using private drive.file access.'
            : isBangla
              ? 'মিডিয়া পাঠাতে ও ব্যাকআপ রাখতে আপনার ব্যক্তিগত Google Drive কানেক্ট করুন।'
              : 'Connect your personal Google Drive to store and share private media.'}
        </p>
        <Link
          to={ROUTES.STORAGE_SETTINGS}
          className="inline-block text-xs font-semibold text-[#0084FF] hover:underline"
        >
          {isBangla ? 'স্টোরেজ ম্যানেজ করুন →' : 'Manage storage →'}
        </Link>
      </div>

      {/* Shared Media, Files & Voice */}
      <div className="p-4 space-y-3 border-b border-line">
        <div className="flex items-center gap-1.5">
          {[
            { key: 'media', label: isBangla ? 'ছবি' : 'Media', Icon: ImageIcon },
            { key: 'files', label: isBangla ? 'ফাইল' : 'Files', Icon: FileText },
            { key: 'voice', label: isBangla ? 'ভয়েস' : 'Voice', Icon: Mic },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setMediaTab(tab.key)}
              className={cn(
                'flex-1 py-1.5 px-2 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors',
                mediaTab === tab.key
                  ? 'bg-[#0084FF] text-white'
                  : 'bg-surface-muted text-ink-muted hover:text-ink'
              )}
            >
              <tab.Icon className="h-3.5 w-3.5" />
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        {mediaTab === 'media' &&
          (mediaItems.length === 0 ? (
            <p className="text-xs text-ink-muted text-center py-3">
              {isBangla ? 'কোনো শেয়ারকৃত ছবি নেই।' : 'No shared photos yet.'}
            </p>
          ) : (
            <div className="space-y-2">
              {mediaItems.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => openAttachment(m)}
                  className="w-full p-2.5 rounded-xl bg-bg border border-line flex items-center gap-2.5 text-left cursor-pointer"
                >
                  <ImageIcon className="h-4 w-4 text-secondary shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-ink truncate">{m.attachment.name}</p>
                    <p className="text-[10px] text-ink-muted">{m.attachment.sizeLabel}</p>
                  </div>
                </button>
              ))}
            </div>
          ))}

        {mediaTab === 'files' &&
          (fileItems.length === 0 ? (
            <p className="text-xs text-ink-muted text-center py-3">
              {isBangla ? 'কোনো ডকুমেন্ট নেই।' : 'No shared documents yet.'}
            </p>
          ) : (
            <div className="space-y-2">
              {fileItems.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => openAttachment(m)}
                  className="w-full p-2.5 rounded-xl bg-bg border border-line flex items-center gap-2.5 text-left cursor-pointer"
                >
                  <FileText className="h-4 w-4 text-secondary shrink-0" />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-ink truncate">{m.attachment.name}</p>
                    <p className="text-[10px] text-ink-muted">{m.attachment.sizeLabel}</p>
                  </div>
                </button>
              ))}
            </div>
          ))}

        {mediaTab === 'voice' &&
          (voiceItems.length === 0 ? (
            <p className="text-xs text-ink-muted text-center py-3">
              {isBangla ? 'কোনো ভয়েস নোট নেই।' : 'No voice messages yet.'}
            </p>
          ) : (
            <div className="space-y-2">
              {voiceItems.map((m) => (
                <div
                  key={m.id}
                  className="p-2.5 rounded-xl bg-bg border border-line flex items-center justify-between text-xs"
                >
                  <span className="truncate font-medium text-ink">{m.attachment.name}</span>
                  <span className="text-ink-muted shrink-0 ml-2">{m.attachment.durationLabel}</span>
                </div>
              ))}
            </div>
          ))}
      </div>

      {/* Group Members */}
      {conversation.type === 'group' && (
        <div className="p-4 space-y-3 border-b border-line">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            {isBangla ? 'গ্রুপ সদস্যবৃন্দ' : 'Group Members'}
          </h3>
          <div className="space-y-2.5">
            {(conversation.members || []).map((m) => (
              <Link
                key={m.id}
                to={`/members/${m.username}`}
                className="flex items-center justify-between gap-2 hover:bg-surface-muted p-1.5 rounded-xl -mx-1.5"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Avatar name={m.fullName} size="sm" online={m.online} />
                  <span className="text-xs font-medium text-ink truncate">{m.fullName}</span>
                </div>
                {m.role === 'admin' && <Badge tone="accent">Admin</Badge>}
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Honest Encryption Transparency Notice */}
      <div className="p-4 text-[11px] text-ink-muted flex items-start gap-2 leading-relaxed">
        <ShieldCheck className="h-4 w-4 text-secondary shrink-0 mt-0.5" />
        <p>
          {isBangla
            ? 'আর্কিটেকচারটি ভবিষ্যৎ End-to-End Encryption-এর উপযোগী করে ডিজাইন করা হচ্ছে; এটি এখনো লাইভ E2EE হিসেবে চালু নয়।'
            : 'Architecture is designed to support future End-to-End Encryption; live E2EE is not yet active.'}
        </p>
      </div>
    </aside>
  );
}
