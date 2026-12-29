import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Archive,
  Bell,
  BellOff,
  Camera,
  FileText,
  HardDrive,
  Image as ImageIcon,
  Megaphone,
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
import { conversationsApi, storageApi } from '@/services/api';
import { InlineVoicePlayer } from './InlineMedia';
import { useMessagingStore } from '@/store/useMessagingStore';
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
  const [shared, setShared] = useState({ media: null, files: null, voice: null });
  const [addOpen, setAddOpen] = useState(false);
  const [candidates, setCandidates] = useState([]);
  const [candidatesLoading, setCandidatesLoading] = useState(false);
  const [groupName, setGroupName] = useState('');
  const currentUserId = useMessagingStore((s) => s.currentUserId);
  const addGroupMembers = useMessagingStore((s) => s.addGroupMembers);
  const removeGroupMember = useMessagingStore((s) => s.removeGroupMember);
  const setGroupMemberRole = useMessagingStore((s) => s.setGroupMemberRole);
  const [roleBusyId, setRoleBusyId] = useState(null);
  const updateGroupInfo = useMessagingStore((s) => s.updateGroupInfo);
  const updateGroupPhoto = useMessagingStore((s) => s.updateGroupPhoto);
  const [announcementDraft, setAnnouncementDraft] = useState(null);
  const [settingsBusy, setSettingsBusy] = useState('');
  const convId = conversation?.id;

  useEffect(() => {
    if (!convId) return undefined;
    let alive = true;
    setShared({ media: null, files: null, voice: null });
    setCandidates([]);
    setAddOpen(false);
    setAnnouncementDraft(null);
    ['media', 'files', 'voice'].forEach((kind) => {
      conversationsApi.listAttachments(convId, kind, currentUserId)
        .then((items) => alive && setShared((prev) => ({ ...prev, [kind]: items })))
        .catch(() => alive && setShared((prev) => ({ ...prev, [kind]: [] })));
    });
    return () => { alive = false; };
  }, [convId, currentUserId]);

  if (!conversation) return null;
  const myRole = (conversation.members || []).find((m) => String(m.id) === String(currentUserId))?.role;
  const isGroupAdmin = conversation.type === 'group' && myRole === 'admin';

  const title =
    conversation.type === 'group' ? conversation.name : conversation.participant?.fullName || 'সদস্য';

  const fallback = (types) => (conversation.messages || []).filter(
    (m) => types.includes(m.type) && m.attachment
  );
  const mediaItems = shared.media ?? fallback(['image', 'video']);
  const fileItems = shared.files ?? fallback(['document']);
  const voiceItems = shared.voice ?? fallback(['voice', 'audio']);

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
          src={conversation.type === 'group' ? conversation.avatarUrl : conversation.participant?.avatarUrl}
          size="xl"
          online={conversation.type === 'private' ? conversation.participant?.online : undefined}
          className="mx-auto"
        />
        <div>
          <h2 className="text-base font-bold text-ink">{title}</h2>
          <p className="text-xs text-ink-muted mt-0.5">
            {conversation.type === 'group'
              ? `${(conversation.members || []).length}/250 ${isBangla ? 'জন সদস্য' : 'members'}`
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
                <div key={m.id} className="p-2.5 rounded-xl bg-bg border border-line text-xs">
                  <InlineVoicePlayer attachment={m.attachment} isMine={false} isBangla={isBangla} compact />
                </div>
              ))}
            </div>
          ))}
      </div>

      {/* Group settings: announcement for everyone, controls for admins */}
      {conversation.type === 'group' &&
        (isGroupAdmin || conversation.announcement || conversation.onlyAdminsCanSend) && (
          <div className="p-4 space-y-3 border-b border-line">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted flex items-center gap-1.5">
              <Megaphone className="h-3.5 w-3.5" />
              {isBangla ? 'গ্রুপ সেটিংস' : 'Group settings'}
            </h3>

            {isGroupAdmin ? (
              <>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-line bg-surface hover:bg-surface-muted text-xs font-medium text-ink cursor-pointer">
                  <Camera className="h-4 w-4 text-secondary" />
                  <span>
                    {settingsBusy === 'photo'
                      ? isBangla
                        ? 'ছবি আপলোড হচ্ছে…'
                        : 'Uploading photo…'
                      : isBangla
                        ? 'গ্রুপের ছবি বদলান'
                        : 'Change group photo'}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="sr-only"
                    disabled={settingsBusy === 'photo'}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) {
                        toast.error(
                          isBangla
                            ? '১০ মেগাবাইটের কম একটি ছবি বেছে নিন।'
                            : 'Choose an image under 10 MB.'
                        );
                        return;
                      }
                      setSettingsBusy('photo');
                      updateGroupPhoto(conversation.id, file)
                        .then(() =>
                          toast.success(
                            isBangla ? 'গ্রুপের ছবি বদলেছে।' : 'Group photo updated.'
                          )
                        )
                        .catch((err) => toast.error(err?.message || 'Failed.'))
                        .finally(() => setSettingsBusy(''));
                    }}
                  />
                </label>

                <div className="space-y-1.5">
                  <label
                    htmlFor="group-announcement"
                    className="text-xs font-medium text-ink"
                  >
                    {isBangla ? 'ঘোষণা' : 'Announcement'}
                  </label>
                  <textarea
                    id="group-announcement"
                    rows={2}
                    value={announcementDraft ?? conversation.announcement ?? ''}
                    onChange={(e) => setAnnouncementDraft(e.target.value)}
                    placeholder={
                      isBangla
                        ? 'সবার জন্য একটি ঘোষণা লিখুন…'
                        : 'Write an announcement for everyone…'
                    }
                    className="w-full rounded-xl border border-line bg-bg p-2.5 text-xs text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-secondary/30 resize-y"
                  />
                  <button
                    type="button"
                    disabled={
                      settingsBusy === 'announcement' ||
                      (announcementDraft ?? conversation.announcement ?? '') ===
                        (conversation.announcement ?? '')
                    }
                    onClick={() => {
                      setSettingsBusy('announcement');
                      updateGroupInfo(conversation.id, {
                        announcement: (announcementDraft ?? '').trim(),
                      })
                        .then(() => {
                          setAnnouncementDraft(null);
                          toast.success(
                            isBangla ? 'ঘোষণা সংরক্ষিত হয়েছে।' : 'Announcement saved.'
                          );
                        })
                        .catch((err) => toast.error(err?.message || 'Failed.'))
                        .finally(() => setSettingsBusy(''));
                    }}
                    className="h-8 px-2.5 rounded-lg bg-[#0084FF] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {isBangla ? 'ঘোষণা সংরক্ষণ করুন' : 'Save announcement'}
                  </button>
                </div>

                {[
                  {
                    key: 'onlyAdminsCanSend',
                    value: Boolean(conversation.onlyAdminsCanSend),
                    label: isBangla
                      ? 'শুধু অ্যাডমিনরা মেসেজ পাঠাতে পারবেন'
                      : 'Only admins can send messages',
                  },
                  {
                    key: 'inviteEnabled',
                    value: conversation.inviteEnabled !== false,
                    label: isBangla
                      ? 'সদস্যরা নতুন সদস্য যোগ করতে পারবেন'
                      : 'Members can add new members',
                  },
                ].map((setting) => (
                  <label
                    key={setting.key}
                    className="flex items-center justify-between gap-3 text-xs font-medium text-ink cursor-pointer"
                  >
                    <span>{setting.label}</span>
                    <input
                      type="checkbox"
                      checked={setting.value}
                      disabled={settingsBusy === setting.key}
                      onChange={(e) => {
                        const next = e.target.checked;
                        setSettingsBusy(setting.key);
                        updateGroupInfo(conversation.id, { [setting.key]: next })
                          .then(() =>
                            toast.success(
                              isBangla ? 'সেটিং সংরক্ষিত হয়েছে।' : 'Setting saved.'
                            )
                          )
                          .catch((err) => toast.error(err?.message || 'Failed.'))
                          .finally(() => setSettingsBusy(''));
                      }}
                      className="h-4 w-4 accent-primary cursor-pointer shrink-0"
                    />
                  </label>
                ))}
              </>
            ) : (
              <>
                {conversation.announcement && (
                  <p className="text-xs text-ink leading-relaxed whitespace-pre-wrap rounded-xl bg-accent/10 border border-accent/30 p-2.5">
                    {conversation.announcement}
                  </p>
                )}
                {conversation.onlyAdminsCanSend && (
                  <p className="text-[11px] text-ink-muted">
                    {isBangla
                      ? 'এই গ্রুপে শুধু অ্যাডমিনরা মেসেজ পাঠাতে পারেন।'
                      : 'Only admins can send messages in this group.'}
                  </p>
                )}
              </>
            )}
          </div>
        )}

      {/* Group Members */}
      {conversation.type === 'group' && (
        <div className="p-4 space-y-3 border-b border-line">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
            {isBangla ? 'গ্রুপ সদস্যবৃন্দ' : 'Group Members'} (
            {(conversation.members || []).length}/250)
          </h3>
          {isGroupAdmin && (
            <div className="flex gap-2">
              <input value={groupName} onChange={(e) => setGroupName(e.target.value)}
                placeholder={conversation.name}
                className="flex-1 min-w-0 h-8 px-2 rounded-lg bg-surface-muted text-xs text-ink focus:outline-none" />
              <button type="button" disabled={!groupName.trim()}
                onClick={() => updateGroupInfo(conversation.id, { name: groupName.trim() })
                  .then(() => { setGroupName(''); toast.success(isBangla ? 'গ্রুপের নাম বদলেছে।' : 'Group renamed.'); })
                  .catch((e) => toast.error(e?.message || 'Failed.'))}
                className="h-8 px-2.5 rounded-lg bg-[#0084FF] text-white text-xs font-semibold disabled:opacity-50 cursor-pointer">
                {isBangla ? 'নাম বদলান' : 'Rename'}
              </button>
            </div>
          )}
          <div className="space-y-2.5">
            {(conversation.members || []).map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-2 p-1.5 rounded-xl -mx-1.5 hover:bg-surface-muted">
                <Link to={`/members/${m.username}`} className="flex items-center gap-2.5 min-w-0">
                  <Avatar name={m.fullName} src={m.avatarUrl} size="sm" online={m.online} />
                  <span className="text-xs font-medium text-ink truncate">{m.fullName}</span>
                </Link>
                <span className="flex items-center gap-1.5 shrink-0">
                  {m.role === 'admin' && <Badge tone="accent">Admin</Badge>}
                  {isGroupAdmin && String(m.id) !== String(currentUserId) && (
                    <button
                      type="button"
                      disabled={roleBusyId === m.id}
                      aria-label={
                        m.role === 'admin'
                          ? isBangla ? 'অ্যাডমিন থেকে সরান' : 'Demote to member'
                          : isBangla ? 'অ্যাডমিন করুন' : 'Promote to admin'
                      }
                      onClick={() => {
                        const nextRole = m.role === 'admin' ? 'member' : 'admin';
                        setRoleBusyId(m.id);
                        setGroupMemberRole(conversation.id, m.id, nextRole)
                          .then(() =>
                            toast.success(
                              nextRole === 'admin'
                                ? isBangla ? 'অ্যাডমিন করা হয়েছে।' : 'Promoted to admin.'
                                : isBangla ? 'সাধারণ সদস্য করা হয়েছে।' : 'Demoted to member.'
                            )
                          )
                          .catch((e) => toast.error(e?.message || 'Failed.'))
                          .finally(() => setRoleBusyId(null));
                      }}
                      className="text-[11px] font-semibold text-[#0084FF] hover:underline disabled:opacity-50 cursor-pointer"
                    >
                      {m.role === 'admin'
                        ? isBangla ? 'অ্যাডমিন সরান' : 'Demote'
                        : isBangla ? 'অ্যাডমিন করুন' : 'Make admin'}
                    </button>
                  )}
                  {isGroupAdmin && String(m.id) !== String(currentUserId) && (
                    <button type="button" aria-label={isBangla ? 'সদস্য সরান' : 'Remove member'}
                      onClick={() => removeGroupMember(conversation.id, m.id)
                        .then(() => toast.success(isBangla ? 'সদস্য সরানো হয়েছে।' : 'Member removed.'))
                        .catch((e) => toast.error(e?.message || 'Failed.'))}
                      className="text-[11px] font-semibold text-danger hover:underline cursor-pointer">
                      {isBangla ? 'সরান' : 'Remove'}
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
          {isGroupAdmin && (
            <div>
              <button type="button"
                onClick={async () => {
                  const opening = !addOpen;
                  setAddOpen(opening);
                  if (opening) {
                    // Refetch on EVERY open: mutual friends and group
                    // membership change while the drawer is closed, so a
                    // cached list goes stale (new friend missing, removed
                    // member still offered).
                    setCandidatesLoading(true);
                    try {
                      const mutual = await conversationsApi.mutualMembers().catch(() => []);
                      const memberIds = new Set((conversation.members || []).map((m) => String(m.id)));
                      setCandidates(mutual.filter((u) => !memberIds.has(String(u.id))));
                    } finally {
                      setCandidatesLoading(false);
                    }
                  }
                }}
                className="text-xs font-semibold text-[#0084FF] hover:underline cursor-pointer">
                {isBangla ? '+ সদস্য যোগ করুন' : '+ Add member'}
              </button>
              {addOpen && candidates.map((u) => (
                <button key={u.id} type="button"
                  onClick={() => addGroupMembers(conversation.id, [u.id])
                    .then(() => { setCandidates((prev) => prev.filter((x) => x.id !== u.id)); toast.success(isBangla ? 'সদস্য যোগ হয়েছে।' : 'Member added.'); })
                    .catch((e) => toast.error(e?.message || 'Failed.'))}
                  className="w-full flex items-center gap-2.5 p-1.5 rounded-xl hover:bg-surface-muted text-left cursor-pointer">
                  <Avatar name={u.fullName} src={u.avatarUrl} size="sm" />
                  <span className="text-xs font-medium text-ink truncate">{u.fullName}</span>
                </button>
              ))}
              {addOpen && candidatesLoading && (
                <p className="text-[11px] text-ink-muted">{isBangla ? 'বন্ধুদের তালিকা লোড হচ্ছে…' : 'Loading friends…'}</p>
              )}
              {addOpen && !candidatesLoading && candidates.length === 0 && (
                <p className="text-[11px] text-ink-muted">{isBangla ? 'যোগ করার মতো বন্ধু নেই।' : 'No friends available to add.'}</p>
              )}
            </div>
          )}
          <button type="button"
            onClick={() => removeGroupMember(conversation.id, currentUserId)
              .then(() => toast.success(isBangla ? 'গ্রুপ ছেড়েছেন।' : 'You left the group.'))
              .catch((e) => toast.error(e?.message || 'Failed.'))}
            className="text-xs font-semibold text-danger hover:underline cursor-pointer">
            {isBangla ? 'গ্রুপ ছাড়ুন' : 'Leave group'}
          </button>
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
