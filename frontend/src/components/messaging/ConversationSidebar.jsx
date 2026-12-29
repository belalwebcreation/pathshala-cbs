import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BellOff,
  HardDrive,
  Pin,
  Plus,
  Search,
  Sparkles,
  Users,
} from 'lucide-react';
import { Avatar } from '@/components/common/Avatar';
import { NewGroupModal } from '@/components/messaging/NewGroupModal';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';
import { cn, formatRelativeDate } from '@/utils/cn';
import { presenceLabel } from '@/utils/presence';
import { mutualRuleText } from '@/utils/followGate';

const FILTERS = [
  { key: 'all', bn: 'সব', en: 'All' },
  { key: 'unread', bn: 'অপঠিত', en: 'Unread' },
  { key: 'groups', bn: 'গ্রুপ', en: 'Groups' },
  { key: 'archived', bn: 'আর্কাইভ', en: 'Archived' },
];

export function ConversationSidebar({
  conversations,
  activeId,
  onSelect,
  query,
  onQueryChange,
  filter,
  onFilterChange,
  storageConnected,
}) {
  const { isBangla, lang } = useTranslation();
  const [newGroupOpen, setNewGroupOpen] = useState(false);

  const onlineContacts = conversations.filter(
    (c) => c.type === 'private' && c.participant?.online
  );

  return (
    <div className="flex flex-col h-full bg-surface border-r border-line">
      {/* Header */}
      <div className="px-4 pt-4 pb-3 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-xl font-bold text-ink">
            {isBangla ? 'চ্যাটসমূহ' : 'Chats'}
          </h1>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setNewGroupOpen(true)}
              title={isBangla ? 'নতুন গ্রুপ' : 'New Group'}
              aria-label={isBangla ? 'নতুন গ্রুপ তৈরি করুন' : 'Create a new group'}
              className="h-9 w-9 rounded-full bg-[#0084FF] hover:bg-[#0073E6] text-white inline-flex items-center justify-center transition-colors cursor-pointer"
            >
              <Plus className="h-4 w-4" />
            </button>
            <Link
              to={ROUTES.GROUPS}
              title={isBangla ? 'গ্রুপ তৈরি / দেখুন' : 'Groups'}
              className="h-9 w-9 rounded-full bg-surface-muted hover:bg-primary/10 text-ink hover:text-primary inline-flex items-center justify-center transition-colors"
            >
              <Users className="h-4 w-4" />
            </Link>
            <Link
              to={ROUTES.STORAGE_SETTINGS}
              title={isBangla ? 'Google Drive স্টোরেজ' : 'Google Drive Storage'}
              className={cn(
                'h-9 w-9 rounded-full inline-flex items-center justify-center transition-colors',
                storageConnected
                  ? 'bg-success/15 text-success'
                  : 'bg-surface-muted hover:bg-accent/20 text-ink-muted hover:text-accent-hover'
              )}
            >
              <HardDrive className="h-4 w-4" />
            </Link>
          </div>
        </div>

        {/* Rounded Messenger-style search */}
        <div className="relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => onQueryChange(e.target.value)}
            placeholder={isBangla ? 'কথোপকথন খুঁজুন...' : 'Search Messenger...'}
            className="w-full h-10 pl-10 pr-4 rounded-full bg-surface-muted text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-secondary/35"
          />
        </div>

        {/* Filter pills */}
        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <button
                key={f.key}
                type="button"
                onClick={() => onFilterChange(f.key)}
                className={cn(
                  'px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0',
                  active
                    ? 'bg-[#0084FF] text-white'
                    : 'bg-surface-muted text-ink-muted hover:text-ink'
                )}
              >
                {isBangla ? f.bn : f.en}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setNewGroupOpen(true)}
            className="ml-auto px-3 py-1 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1 bg-[#0084FF]/10 text-[#0084FF] hover:bg-[#0084FF]/20 transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" />
            {isBangla ? 'নতুন গ্রুপ' : 'New Group'}
          </button>
        </div>
      </div>

      {/* Active Now horizontal avatar strip (Messenger feel) */}
      {onlineContacts.length > 0 && filter === 'all' && !query && (
        <div className="px-4 pb-3 border-b border-line/60">
          <p className="text-[11px] font-semibold text-ink-muted mb-2 uppercase tracking-wider">
            {isBangla ? 'এখন সক্রিয়' : 'Active Now'}
          </p>
          <div className="flex items-center gap-3 overflow-x-auto pb-1">
            {onlineContacts.map((conv) => (
              <button
                key={conv.id}
                type="button"
                onClick={() => onSelect(conv.id)}
                className="flex flex-col items-center gap-1 shrink-0 w-14 group cursor-pointer"
              >
                <Avatar
                  name={conv.participant?.fullName || 'সদস্য'}
                  src={conv.participant?.avatarUrl}
                  size="md"
                  online
                  className="ring-2 ring-secondary/30 group-hover:ring-secondary transition-all rounded-full"
                />
                <span className="text-[11px] text-ink-muted truncate w-full text-center">
                  {(conv.participant?.fullName || 'সদস্য').split(' ')[0]}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Conversations List */}
      <div className="msg-scroll flex-1 overflow-y-auto p-2 space-y-0.5">
        {conversations.length === 0 ? (
          <div className="p-6 text-center text-xs text-ink-muted space-y-2">
            <Sparkles className="h-5 w-5 mx-auto opacity-50" />
            <p className="font-semibold text-ink">
              {isBangla ? 'কোনো কথোপকথন পাওয়া যায়নি' : 'No conversations found'}
            </p>
            <p className="leading-relaxed">{mutualRuleText(isBangla)}</p>
            <Link
              to={ROUTES.MEMBERS}
              className="inline-block pt-1 font-semibold text-secondary hover:underline"
            >
              {isBangla ? 'সদস্যদের খুঁজুন →' : 'Find members to follow →'}
            </Link>
          </div>
        ) : (
          conversations.map((conv) => {
            const title = conv.type === 'group' ? conv.name : conv.participant?.fullName || 'সদস্য';
            const online = conv.type === 'private' ? conv.participant?.online : false;
            const lastMsg = conv.messages?.[conv.messages.length - 1];
            const isSelected = conv.id === activeId;
            const hasUnread = conv.unreadCount > 0;

            return (
              <button
                key={conv.id}
                type="button"
                onClick={() => onSelect(conv.id)}
                className={cn(
                  'w-full flex items-center gap-3 p-2.5 rounded-2xl text-left transition-all cursor-pointer',
                  isSelected
                    ? 'bg-[#E7F3FF] dark:bg-[#263951]'
                    : 'hover:bg-[#F2F2F2] dark:hover:bg-white/10'
                )}
              >
                <Avatar
                  name={title}
                  src={conv.type === 'group' ? conv.avatarUrl : conv.participant?.avatarUrl}
                  size="lg"
                  online={conv.type === 'private' ? online : undefined}
                />
                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        'text-sm truncate',
                        hasUnread ? 'font-bold text-ink' : 'font-semibold text-ink'
                      )}
                    >
                      {title}
                    </span>
                    <span className="text-[11px] text-ink-muted shrink-0">
                      {lastMsg
                        ? formatRelativeDate(lastMsg.createdAt, lang)
                        : conv.lastMessageAt
                          ? formatRelativeDate(conv.lastMessageAt, lang)
                          : ''}
                    </span>
                  </div>

                  {conv.type === 'private' && (
                    <p className={cn('flex items-center gap-1 text-[11px] truncate mt-0.5', online ? 'text-green-600 dark:text-green-400 font-medium' : 'text-ink-muted')}>
                      <span className={cn('h-1.5 w-1.5 rounded-full shrink-0', online ? 'bg-green-500' : 'bg-slate-400')} />
                      {presenceLabel(conv.participant, isBangla)}
                    </p>
                  )}
                  <div className="flex items-center justify-between gap-2 mt-0.5">
                    <p
                      className={cn(
                        'text-xs truncate',
                        hasUnread ? 'font-semibold text-ink' : 'text-ink-muted'
                      )}
                    >
                      {conv.typing ? (isBangla ? 'লিখছেন…' : 'typing…') : lastMsg?.content || conv.lastMessagePreview || (isBangla ? 'নতুন চ্যাট শুরু করুন' : 'Start chatting')}
                    </p>
                    <div className="flex items-center gap-1 shrink-0">
                      {conv.isPinned && <Pin className="h-3 w-3 text-accent" />}
                      {conv.isMuted && <BellOff className="h-3 w-3 text-ink-muted" />}
                      {hasUnread && (
                        <span className="flex items-center gap-1">
                          <span className="h-2.5 w-2.5 rounded-full bg-[#0084FF]" aria-label="Unread" />
                          <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#0084FF] text-white text-[10px] font-bold inline-flex items-center justify-center">
                            {conv.unreadCount}
                          </span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </button>
            );
          })
        )}
      </div>

      <NewGroupModal
        open={newGroupOpen}
        onClose={() => setNewGroupOpen(false)}
        onCreated={(group) => {
          // Opens the new group chat (also flips the mobile pane).
          if (group?.id) onSelect(group.id);
        }}
      />
    </div>
  );
}
