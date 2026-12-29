import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import {
  ArrowLeft,
  Ban,
  Bell,
  Check,
  Clock,
  Crown,
  Flag,
  Globe,
  ImagePlus,
  Info,
  Lock,
  Pencil,
  Search,
  Send,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Avatar } from '@/components/common/Avatar';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Input, Textarea } from '@/components/forms/Input';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { RoleBadge } from '@/components/groups/CommunityGroupBadges';
import { PostCard } from '@/components/posts/PostCard';
import {
  isActiveMember,
  isGroupAdmin,
  isGroupMod,
  isGroupOwner,
  privacyLabel,
  roleLabel,
  rulesLines,
  statusLabel,
} from '@/components/groups/communityGroupUi';
import { communityGroupsApi, conversationsApi, postsApi } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useFeedStore } from '@/store/useFeedStore';
import { useTranslation } from '@/hooks/useTranslation';
import { useDebounce } from '@/hooks/useDebounce';
import { ROUTES } from '@/constants/routes';
import { cn, formatRelativeDate } from '@/utils/cn';

const POSTS_PAGE_SIZE = 20;
const MEMBERS_PAGE_SIZE = 30;

const REPORT_REASONS = [
  { value: 'spam', bn: 'স্প্যাম', en: 'Spam' },
  { value: 'harassment', bn: 'হয়রানি', en: 'Harassment' },
  { value: 'hate_speech', bn: 'ঘৃণামূলক বক্তব্য', en: 'Hate speech' },
  { value: 'misinformation', bn: 'ভুল তথ্য', en: 'Misinformation' },
  { value: 'inappropriate', bn: 'অনুপযুক্ত কনটেন্ট', en: 'Inappropriate content' },
  { value: 'copyright', bn: 'কপিরাইট লঙ্ঘন', en: 'Copyright violation' },
  { value: 'other', bn: 'অন্যান্য', en: 'Other' },
];

const NOTIFICATION_SETTINGS = [
  { value: 'all', bn: 'সব পোস্টের নোটিফিকেশন', en: 'All posts' },
  { value: 'highlights', bn: 'শুধু গুরুত্বপূর্ণ পোস্ট', en: 'Highlights only' },
  { value: 'off', bn: 'নোটিফিকেশন বন্ধ', en: 'Off' },
];

function ModalShell({ title, icon: Icon, onClose, children, wide = false }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'w-full max-h-[90vh] overflow-y-auto rounded-2xl border border-line bg-surface p-5 space-y-4 shadow-xl',
          wide ? 'max-w-lg' : 'max-w-md'
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          {Icon && (
            <span className="h-9 w-9 rounded-full bg-primary/10 text-primary inline-flex items-center justify-center">
              <Icon className="h-5 w-5" />
            </span>
          )}
          <h2 className="flex-1 text-base font-bold text-ink">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="h-8 w-8 rounded-full inline-flex items-center justify-center text-ink-muted hover:bg-surface-muted cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function InviteModal({ group, existingMemberIds, isBangla, onClose, onInvited }) {
  const [members, setMembers] = useState(null);
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [isInviting, setIsInviting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    conversationsApi
      .mutualMembers()
      .then((items) => {
        if (!cancelled) setMembers(items);
      })
      .catch(() => {
        if (!cancelled) setMembers([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (members || []).filter(
      (m) =>
        !existingMemberIds.has(m.id) &&
        (!q ||
          m.fullName?.toLowerCase().includes(q) ||
          m.username?.toLowerCase().includes(q))
    );
  }, [members, query, existingMemberIds]);

  const toggle = (id) =>
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );

  const handleInvite = async () => {
    if (selectedIds.length === 0) return;
    setIsInviting(true);
    try {
      await communityGroupsApi.invite(group.slug, selectedIds);
      toast.success(isBangla ? 'আমন্ত্রণ পাঠানো হয়েছে!' : 'Invitations sent!');
      onClose?.();
      onInvited?.();
    } catch (err) {
      toast.error(
        err?.message ||
          (isBangla ? 'আমন্ত্রণ পাঠানো যায়নি।' : 'Could not send invitations.')
      );
    } finally {
      setIsInviting(false);
    }
  };

  return (
    <ModalShell
      title={isBangla ? 'বন্ধুদের আমন্ত্রণ জানান' : 'Invite friends'}
      icon={UserPlus}
      onClose={onClose}
    >
      <p className="text-xs text-ink-muted leading-relaxed">
        {isBangla
          ? 'শুধু যারা আপনাকে follow back করেছেন, তাদেরই আমন্ত্রণ জানানো যাবে।'
          : 'Only members who follow you back can be invited.'}
      </p>
      <label className="relative block">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={isBangla ? 'সদস্য খুঁজুন...' : 'Search members...'}
          className="w-full h-10 pl-10 pr-4 rounded-full bg-surface-muted text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-secondary/35"
        />
      </label>
      <div className="max-h-64 overflow-y-auto rounded-xl border border-line p-1.5 space-y-0.5">
        {members === null ? (
          <p className="px-3 py-6 text-center text-sm text-ink-muted">
            {isBangla ? 'সদস্য লোড হচ্ছে…' : 'Loading members…'}
          </p>
        ) : filtered.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-ink-muted">
            {isBangla
              ? 'আমন্ত্রণ জানানোর মতো নতুন বন্ধু পাওয়া যায়নি।'
              : 'No new friends available to invite.'}
          </p>
        ) : (
          filtered.map((m) => {
            const active = selectedIds.includes(m.id);
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => toggle(m.id)}
                aria-pressed={active}
                className={cn(
                  'w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer',
                  active ? 'bg-primary/10' : 'hover:bg-surface-muted'
                )}
              >
                <Avatar name={m.fullName} src={m.avatarUrl} size="md" />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold truncate text-ink">
                    {m.fullName}
                  </span>
                  <span className="block text-xs truncate text-ink-muted">
                    @{m.username}
                  </span>
                </span>
                <span
                  className={cn(
                    'h-5 w-5 rounded-full border inline-flex items-center justify-center shrink-0',
                    active
                      ? 'bg-primary border-primary text-white'
                      : 'border-line text-transparent'
                  )}
                >
                  <Check className="h-3 w-3" />
                </span>
              </button>
            );
          })
        )}
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          {isBangla ? 'বাতিল' : 'Cancel'}
        </Button>
        <Button
          type="button"
          variant="primary"
          isLoading={isInviting}
          disabled={selectedIds.length === 0}
          onClick={handleInvite}
        >
          {isBangla
            ? `আমন্ত্রণ পাঠান${selectedIds.length ? ` (${selectedIds.length})` : ''}`
            : `Send invite${selectedIds.length ? ` (${selectedIds.length})` : ''}`}
        </Button>
      </div>
    </ModalShell>
  );
}

function EditGroupModal({ group, isBangla, onClose, onSaved }) {
  const [name, setName] = useState(group.name || '');
  const [description, setDescription] = useState(group.description || '');
  const [privacy, setPrivacy] = useState(group.privacy || 'public');
  const [rules, setRules] = useState(rulesLines(group.rules).join('\n'));
  const [postApproval, setPostApproval] = useState(Boolean(group.postApproval));
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error(isBangla ? 'গ্রুপের নাম লিখুন।' : 'Enter a group name.');
      return;
    }
    setIsSaving(true);
    try {
      const updated = await communityGroupsApi.update(group.slug, {
        name: name.trim(),
        description: description.trim(),
        privacy,
        rules: rules.trim(),
        postApproval,
      });
      toast.success(isBangla ? 'গ্রুপ আপডেট হয়েছে।' : 'Group updated.');
      onClose?.();
      onSaved?.(updated);
    } catch (err) {
      toast.error(
        err?.message ||
          (isBangla ? 'গ্রুপ আপডেট করা যায়নি।' : 'Could not update the group.')
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalShell
      title={isBangla ? 'গ্রুপ সম্পাদনা করুন' : 'Edit group'}
      icon={Pencil}
      onClose={onClose}
      wide
    >
      <form onSubmit={handleSave} className="space-y-4">
        <Input
          id="edit-group-name"
          label={isBangla ? 'গ্রুপের নাম *' : 'Group name *'}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Textarea
          id="edit-group-desc"
          rows={3}
          label={isBangla ? 'বিবরণ' : 'Description'}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-ink">
            {isBangla ? 'গোপনীয়তা' : 'Privacy'}
          </legend>
          <div className="grid grid-cols-2 gap-2">
            {[
              { value: 'public', icon: Globe, title: isBangla ? 'পাবলিক' : 'Public' },
              { value: 'private', icon: Lock, title: isBangla ? 'প্রাইভেট' : 'Private' },
            ].map((option) => {
              const Icon = option.icon;
              const active = privacy === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setPrivacy(option.value)}
                  aria-pressed={active}
                  className={cn(
                    'rounded-xl border p-3 flex items-center gap-1.5 text-sm font-semibold text-ink transition-colors cursor-pointer',
                    active
                      ? 'border-primary bg-primary/5 ring-1 ring-primary/40'
                      : 'border-line hover:border-secondary'
                  )}
                >
                  <Icon className="h-4 w-4 text-primary" />
                  {option.title}
                </button>
              );
            })}
          </div>
        </fieldset>
        <Textarea
          id="edit-group-rules"
          rows={3}
          label={isBangla ? 'গ্রুপের নিয়ম' : 'Group rules'}
          hint={isBangla ? 'প্রতি লাইনে একটি করে নিয়ম লিখুন।' : 'One rule per line.'}
          value={rules}
          onChange={(e) => setRules(e.target.value)}
        />
        <label className="flex items-start gap-2.5 rounded-xl border border-line p-3 cursor-pointer hover:border-secondary transition-colors">
          <input
            type="checkbox"
            checked={postApproval}
            onChange={(e) => setPostApproval(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-primary cursor-pointer"
          />
          <span className="text-sm font-medium text-ink">
            {isBangla
              ? 'পোস্ট অনুমোদন লাগবে (মডারেটর অনুমোদনের পর পোস্ট প্রকাশিত হবে)'
              : 'Require post approval (posts appear after a moderator approves)'}
          </span>
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {isBangla ? 'বাতিল' : 'Cancel'}
          </Button>
          <Button type="submit" variant="primary" isLoading={isSaving} disabled={!name.trim()}>
            {isBangla ? 'সংরক্ষণ করুন' : 'Save changes'}
          </Button>
        </div>
      </form>
    </ModalShell>
  );
}

/** Report the group itself or one group post (reason + optional details). */
function ReportModal({ target, group, isBangla, onClose }) {
  const [reason, setReason] = useState('spam');
  const [details, setDetails] = useState('');
  const [isSending, setIsSending] = useState(false);
  const isPost = target?.type === 'post';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setIsSending(true);
    try {
      if (isPost) {
        await communityGroupsApi.reportPost(group.slug, target.post.id, {
          reason,
          details: details.trim(),
        });
      } else {
        await communityGroupsApi.reportGroup(group.slug, {
          reason,
          details: details.trim(),
        });
      }
      toast.success(
        isBangla
          ? 'রিপোর্টটি মডারেশন টিমের কাছে পাঠানো হয়েছে।'
          : 'Report sent to the moderation team.'
      );
      onClose?.();
    } catch (err) {
      toast.error(
        err?.status === 409
          ? isBangla
            ? 'আপনি ইতিমধ্যে এটি রিপোর্ট করেছেন।'
            : 'You already have an open report for this.'
          : err?.message || (isBangla ? 'রিপোর্ট পাঠানো যায়নি।' : 'Could not send the report.')
      );
    } finally {
      setIsSending(false);
    }
  };

  return (
    <ModalShell
      title={
        isPost
          ? isBangla
            ? 'পোস্ট রিপোর্ট করুন'
            : 'Report post'
          : isBangla
            ? 'গ্রুপ রিপোর্ট করুন'
            : 'Report group'
      }
      icon={Flag}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="report-reason" className="text-sm font-medium text-ink">
            {isBangla ? 'কারণ' : 'Reason'}
          </label>
          <select
            id="report-reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="w-full h-10 px-3 rounded-xl border border-line bg-surface text-sm text-ink focus:outline-none focus:ring-2 focus:ring-secondary/30"
          >
            {REPORT_REASONS.map((r) => (
              <option key={r.value} value={r.value}>
                {isBangla ? r.bn : r.en}
              </option>
            ))}
          </select>
        </div>
        <Textarea
          id="report-details"
          rows={3}
          label={isBangla ? 'বিস্তারিত (ঐচ্ছিক)' : 'Details (optional)'}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {isBangla ? 'বাতিল' : 'Cancel'}
          </Button>
          <Button type="submit" variant="primary" isLoading={isSending}>
            <Flag className="h-4 w-4" />
            {isBangla ? 'রিপোর্ট পাঠান' : 'Send report'}
          </Button>
        </div>
      </form>
    </ModalShell>
  );
}

/** Owner-only: pick an active member, then confirm the handover. */
function TransferOwnershipModal({ group, currentUserId, isBangla, onClose, onPick }) {
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounce(query, 300);
  const [members, setMembers] = useState(null);
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setMembers(null);
    communityGroupsApi
      .listMembers(group.slug, {
        status: 'active',
        q: debouncedQuery.trim(),
        page: 1,
        limit: MEMBERS_PAGE_SIZE,
      })
      .then(({ items }) => {
        if (!cancelled) {
          setMembers(
            items.filter(
              (m) => String(m.id) !== String(currentUserId) && m.role !== 'owner'
            )
          );
        }
      })
      .catch(() => {
        if (!cancelled) setMembers([]);
      });
    return () => {
      cancelled = true;
    };
  }, [group.slug, debouncedQuery, currentUserId]);

  return (
    <ModalShell
      title={isBangla ? 'গ্রুপের মালিকানা হস্তান্তর' : 'Transfer group ownership'}
      icon={Crown}
      onClose={onClose}
    >
      <p className="text-xs text-ink-muted leading-relaxed">
        {isBangla
          ? 'নতুন মালিক গ্রুপের পূর্ণ নিয়ন্ত্রণ পাবেন। আপনি অ্যাডমিন হিসেবে থাকবেন।'
          : 'The new owner gets full control of the group. You will stay on as an admin.'}
      </p>
      <label className="relative block">
        <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted pointer-events-none" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={isBangla ? 'সক্রিয় সদস্য খুঁজুন...' : 'Search active members...'}
          className="w-full h-10 pl-10 pr-4 rounded-full bg-surface-muted text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-secondary/35"
        />
      </label>
      <div className="max-h-64 overflow-y-auto rounded-xl border border-line p-1.5 space-y-0.5">
        {members === null ? (
          <p className="px-3 py-6 text-center text-sm text-ink-muted">
            {isBangla ? 'সদস্য লোড হচ্ছে…' : 'Loading members…'}
          </p>
        ) : members.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-ink-muted">
            {isBangla ? 'কোনো সক্রিয় সদস্য পাওয়া যায়নি।' : 'No active members found.'}
          </p>
        ) : (
          members.map((m) => {
            const active = selected?.id === m.id;
            return (
              <button
                key={m.id}
                type="button"
                onClick={() => setSelected(m)}
                aria-pressed={active}
                className={cn(
                  'w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer',
                  active ? 'bg-primary/10' : 'hover:bg-surface-muted'
                )}
              >
                <Avatar name={m.fullName} src={m.avatarUrl} size="md" />
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold truncate text-ink">
                    {m.fullName}
                  </span>
                  <span className="block text-xs truncate text-ink-muted">
                    @{m.username} · {roleLabel(m.role, isBangla)}
                  </span>
                </span>
                {active && <Check className="h-4 w-4 text-primary shrink-0" />}
              </button>
            );
          })
        )}
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onClose}>
          {isBangla ? 'বাতিল' : 'Cancel'}
        </Button>
        <Button
          type="button"
          variant="primary"
          disabled={!selected}
          onClick={() => selected && onPick(selected)}
        >
          <Crown className="h-4 w-4" />
          {isBangla ? 'মালিকানা দিন' : 'Transfer ownership'}
        </Button>
      </div>
    </ModalShell>
  );
}

const emptyMemberPage = { items: [], page: 0, hasMore: false, total: 0 };

export function CommunityGroupDetailPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const { isBangla, lang } = useTranslation();
  const currentUser = useAuthStore((s) => s.user);

  // Group posts live in the feed store's communityGroup slice so the
  // shared PostCard (reactions/comments/edit/delete/share) updates
  // them exactly like feed posts.
  const slicePosts = useFeedStore((s) => s.feedSlices.communityGroup.posts);
  const setExternalPosts = useFeedStore((s) => s.setExternalPosts);
  const prependExternalPost = useFeedStore((s) => s.prependExternalPost);
  const clearExternalPosts = useFeedStore((s) => s.clearExternalPosts);
  const patchPostEverywhere = useFeedStore((s) => s.patchPostEverywhere);
  const removePostLocally = useFeedStore((s) => s.removePostLocally);

  const [group, setGroup] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('posts');

  const [postsStatus, setPostsStatus] = useState('idle'); // idle|loading|loaded|error
  const [postsError, setPostsError] = useState(null);
  const [postsMeta, setPostsMeta] = useState({ page: 0, hasMore: false, total: 0 });
  const [pendingMeta, setPendingMeta] = useState({ page: 0, hasMore: false, total: 0 });
  const [loadingMorePosts, setLoadingMorePosts] = useState(false);
  const [loadingMorePending, setLoadingMorePending] = useState(false);
  const [postActionBusyId, setPostActionBusyId] = useState('');

  const [activeMembers, setActiveMembers] = useState(null); // {items,page,hasMore,total}
  const [membersError, setMembersError] = useState(null);
  const [memberQuery, setMemberQuery] = useState('');
  const debouncedMemberQuery = useDebounce(memberQuery, 300);
  const [loadingMoreMembers, setLoadingMoreMembers] = useState(false);
  const [pendingMembers, setPendingMembers] = useState(null);
  const [bannedMembers, setBannedMembers] = useState(null);
  const memberSearchSeq = useRef(0);

  const [composer, setComposer] = useState('');
  const [mediaItems, setMediaItems] = useState([]);
  const blobUrlsRef = useRef(new Set());
  const [uploadProgress, setUploadProgress] = useState(null);
  const [isPosting, setIsPosting] = useState(false);

  const [joinBusy, setJoinBusy] = useState(false);
  const [memberBusyId, setMemberBusyId] = useState('');
  const [confirm, setConfirm] = useState(null); // { type, member?, post? }
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState(null); // {type:'group'}|{type:'post',post}
  const [transferOpen, setTransferOpen] = useState(false);
  const [notifSetting, setNotifSetting] = useState(null);
  const [notifBusy, setNotifBusy] = useState(false);

  const mod = isGroupMod(group);
  const admin = isGroupAdmin(group);
  const owner = isGroupOwner(group, currentUser?.id);
  const active = isActiveMember(group);
  const canViewContent =
    group && (group.privacy === 'public' || active);

  const loadGroup = useCallback(async () => {
    const data = await communityGroupsApi.getBySlug(slug);
    setGroup(data);
    return data;
  }, [slug]);

  /* ---------- posts ---------- */
  const loadAllPosts = useCallback(
    async (viewer) => {
      setPostsStatus('loading');
      setPostsError(null);
      try {
        const published = await communityGroupsApi.listPosts(slug, {
          status: 'published',
          page: 1,
          limit: POSTS_PAGE_SIZE,
        });
        setPostsMeta({
          page: published.meta.page,
          hasMore: published.meta.hasMore,
          total: published.meta.total,
        });
        let pendingItems = [];
        // Mods see every pending post; an active author sees their own.
        // A non-mod 403 here just means "no pending view" — not an error.
        if (viewer.mod || viewer.active) {
          try {
            const pending = await communityGroupsApi.listPosts(slug, {
              status: 'pending',
              page: 1,
              limit: POSTS_PAGE_SIZE,
            });
            pendingItems = pending.items;
            setPendingMeta({
              page: pending.meta.page,
              hasMore: pending.meta.hasMore,
              total: pending.meta.total,
            });
          } catch {
            setPendingMeta({ page: 0, hasMore: false, total: 0 });
          }
        } else {
          setPendingMeta({ page: 0, hasMore: false, total: 0 });
        }
        const seen = new Set();
        const merged = [...pendingItems, ...published.items].filter((p) => {
          if (seen.has(p.id)) return false;
          seen.add(p.id);
          return true;
        });
        setExternalPosts('communityGroup', merged);
        setPostsStatus('loaded');
      } catch (e) {
        setPostsError(e);
        setPostsStatus('error');
      }
    },
    [slug, setExternalPosts]
  );

  const loadMorePosts = async () => {
    if (loadingMorePosts || !postsMeta.hasMore) return;
    setLoadingMorePosts(true);
    try {
      const result = await communityGroupsApi.listPosts(group.slug, {
        status: 'published',
        page: postsMeta.page + 1,
        limit: POSTS_PAGE_SIZE,
      });
      setExternalPosts('communityGroup', result.items, { append: true });
      setPostsMeta({
        page: result.meta.page,
        hasMore: result.meta.hasMore,
        total: result.meta.total,
      });
    } catch (err) {
      toast.error(
        err?.message ||
          (isBangla ? 'আরও পোস্ট লোড করা যায়নি।' : 'Could not load more posts.')
      );
    } finally {
      setLoadingMorePosts(false);
    }
  };

  const loadMorePendingPosts = async () => {
    if (loadingMorePending || !pendingMeta.hasMore) return;
    setLoadingMorePending(true);
    try {
      const result = await communityGroupsApi.listPosts(group.slug, {
        status: 'pending',
        page: pendingMeta.page + 1,
        limit: POSTS_PAGE_SIZE,
      });
      setExternalPosts('communityGroup', result.items, { append: true });
      setPendingMeta({
        page: result.meta.page,
        hasMore: result.meta.hasMore,
        total: result.meta.total,
      });
    } catch (err) {
      toast.error(
        err?.message ||
          (isBangla ? 'আরও পোস্ট লোড করা যায়নি।' : 'Could not load more posts.')
      );
    } finally {
      setLoadingMorePending(false);
    }
  };

  /* ---------- members ---------- */
  const loadActiveMembers = useCallback(
    async (q) => {
      const seq = ++memberSearchSeq.current;
      setMembersError(null);
      try {
        const result = await communityGroupsApi.listMembers(slug, {
          status: 'active',
          q: q?.trim() || undefined,
          page: 1,
          limit: MEMBERS_PAGE_SIZE,
        });
        if (seq !== memberSearchSeq.current) return;
        setActiveMembers({
          items: result.items,
          page: result.meta.page,
          hasMore: result.meta.hasMore,
          total: result.meta.total,
        });
      } catch (e) {
        if (seq !== memberSearchSeq.current) return;
        setActiveMembers(emptyMemberPage);
        setMembersError(e);
      }
    },
    [slug]
  );

  const loadMoreMembers = async () => {
    if (!activeMembers?.hasMore || loadingMoreMembers) return;
    setLoadingMoreMembers(true);
    try {
      const result = await communityGroupsApi.listMembers(group.slug, {
        status: 'active',
        q: debouncedMemberQuery.trim() || undefined,
        page: activeMembers.page + 1,
        limit: MEMBERS_PAGE_SIZE,
      });
      setActiveMembers((prev) => {
        const seen = new Set((prev?.items || []).map((m) => m.id));
        return {
          items: [
            ...(prev?.items || []),
            ...result.items.filter((m) => !seen.has(m.id)),
          ],
          page: result.meta.page,
          hasMore: result.meta.hasMore,
          total: result.meta.total,
        };
      });
    } catch (err) {
      toast.error(
        err?.message ||
          (isBangla ? 'আরও সদস্য লোড করা যায়নি।' : 'Could not load more members.')
      );
    } finally {
      setLoadingMoreMembers(false);
    }
  };

  // Join requests + banned list are separate status queries (mods only);
  // the active list never contains them.
  const loadModMembers = useCallback(async () => {
    const [pending, banned] = await Promise.allSettled([
      communityGroupsApi.listMembers(slug, {
        status: 'pending',
        page: 1,
        limit: MEMBERS_PAGE_SIZE,
      }),
      communityGroupsApi.listMembers(slug, {
        status: 'banned',
        page: 1,
        limit: MEMBERS_PAGE_SIZE,
      }),
    ]);
    const shape = (result) =>
      result.status === 'fulfilled'
        ? {
            items: result.value.items,
            page: result.value.meta.page,
            hasMore: result.value.meta.hasMore,
            total: result.value.meta.total,
          }
        : emptyMemberPage;
    setPendingMembers(shape(pending));
    setBannedMembers(shape(banned));
  }, [slug]);

  const loadMoreModMembers = async (status) => {
    const current = status === 'pending' ? pendingMembers : bannedMembers;
    if (!current?.hasMore) return;
    try {
      const result = await communityGroupsApi.listMembers(group.slug, {
        status,
        page: current.page + 1,
        limit: MEMBERS_PAGE_SIZE,
      });
      const setter = status === 'pending' ? setPendingMembers : setBannedMembers;
      setter((prev) => {
        const seen = new Set((prev?.items || []).map((m) => m.id));
        return {
          items: [
            ...(prev?.items || []),
            ...result.items.filter((m) => !seen.has(m.id)),
          ],
          page: result.meta.page,
          hasMore: result.meta.hasMore,
          total: result.meta.total,
        };
      });
    } catch (err) {
      toast.error(err?.message || (isBangla ? 'লোড করা যায়নি।' : 'Could not load more.'));
    }
  };

  /* ---------- lifecycle ---------- */
  useEffect(() => {
    setGroup(null);
    setError(null);
    setTab('posts');
    setPostsStatus('idle');
    setActiveMembers(null);
    setPendingMembers(null);
    setBannedMembers(null);
    setMemberQuery('');
    setNotifSetting(null);
    clearExternalPosts('communityGroup');
    loadGroup().catch(setError);
  }, [loadGroup, clearExternalPosts]);

  // Never leave this group's posts in the shared store after leaving.
  useEffect(
    () => () => {
      clearExternalPosts('communityGroup');
      blobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      blobUrlsRef.current.clear();
    },
    [clearExternalPosts]
  );

  useEffect(() => {
    if (canViewContent && postsStatus === 'idle') {
      loadAllPosts({ mod, active });
    }
  }, [canViewContent, postsStatus, mod, active, loadAllPosts]);

  useEffect(() => {
    if (canViewContent) loadActiveMembers(debouncedMemberQuery);
  }, [canViewContent, debouncedMemberQuery, loadActiveMembers]);

  useEffect(() => {
    if (canViewContent && mod && pendingMembers === null) loadModMembers();
  }, [canViewContent, mod, pendingMembers, loadModMembers]);

  // Notification setting: group payload first, else my own member row.
  useEffect(() => {
    if (notifSetting !== null || !active) return;
    if (group?.myNotificationSetting) {
      setNotifSetting(group.myNotificationSetting);
      return;
    }
    const mine = (activeMembers?.items || []).find(
      (m) => String(m.id) === String(currentUser?.id)
    );
    if (mine?.notificationSetting) setNotifSetting(mine.notificationSetting);
  }, [notifSetting, active, group, activeMembers, currentUser?.id]);

  const publishedPosts = useMemo(
    () =>
      slicePosts
        .filter((p) => p.status !== 'pending')
        .sort((a, b) => {
          const aPinned = Boolean(a.isPinned || a.pinnedInGroup);
          const bPinned = Boolean(b.isPinned || b.pinnedInGroup);
          if (aPinned !== bPinned) return aPinned ? -1 : 1;
          return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
        }),
    [slicePosts]
  );
  // Author group roles (from the loaded member list) so PostCard /
  // CommentSection can respect the moderation hierarchy.
  const groupMemberRoles = useMemo(
    () =>
      Object.fromEntries(
        (activeMembers?.items || []).map((m) => [String(m.id), m.role])
      ),
    [activeMembers]
  );
  const pendingPosts = useMemo(
    () =>
      slicePosts
        .filter((p) => p.status === 'pending')
        .sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0)),
    [slicePosts]
  );
  const myPendingPosts = useMemo(
    () =>
      pendingPosts.filter(
        (p) => currentUser && String(p.author.id) === String(currentUser.id)
      ),
    [pendingPosts, currentUser]
  );

  const existingMemberIds = useMemo(
    () =>
      new Set(
        [
          ...(activeMembers?.items || []),
          ...(pendingMembers?.items || []),
          ...(bannedMembers?.items || []),
        ].map((m) => m.id)
      ),
    [activeMembers, pendingMembers, bannedMembers]
  );

  if (!group && !error) {
    return (
      <div className="max-w-4xl">
        <LoadingState rows={2} />
      </div>
    );
  }
  if (error || !group) {
    return (
      <div className="max-w-4xl space-y-4">
        <Link
          to={ROUTES.COMMUNITY_GROUPS}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-secondary hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          {isBangla ? 'সব গ্রুপ' : 'All groups'}
        </Link>
        <ErrorState
          error={error}
          onRetry={() => {
            setError(null);
            loadGroup().catch(setError);
          }}
        />
      </div>
    );
  }

  const isPrivatePreview = group.privacy === 'private' && !active;

  const refreshAll = async () => {
    await loadGroup().catch(() => {});
    clearExternalPosts('communityGroup');
    setPostsStatus('idle');
    setPendingMembers(null);
    setBannedMembers(null);
    loadActiveMembers(debouncedMemberQuery);
  };

  /* ---------- join / invite ---------- */
  const handleJoin = async () => {
    setJoinBusy(true);
    try {
      await communityGroupsApi.join(group.slug);
      toast.success(
        group.privacy === 'private'
          ? isBangla
            ? 'যোগ দেওয়ার অনুরোধ পাঠানো হয়েছে। অ্যাডমিন অনুমোদন করলেই সদস্য হতে পারবেন।'
            : 'Join request sent. You will be a member once an admin approves.'
          : isBangla
            ? 'গ্রুপে যোগ দিয়েছেন!'
            : 'You joined the group!'
      );
      await refreshAll();
    } catch (err) {
      toast.error(
        err?.message || (isBangla ? 'যোগ দেওয়া যায়নি।' : 'Could not join the group.')
      );
    } finally {
      setJoinBusy(false);
    }
  };

  const handleAcceptInvite = async () => {
    setJoinBusy(true);
    try {
      try {
        await communityGroupsApi.acceptInvite(group.slug);
      } catch (err) {
        // Older backend without the endpoint: join accepts an invite too.
        if (err?.status !== 404 && err?.status !== 405) throw err;
        await communityGroupsApi.join(group.slug);
      }
      toast.success(isBangla ? 'গ্রুপে যোগ দিয়েছেন!' : 'You joined the group!');
      await refreshAll();
    } catch (err) {
      toast.error(
        err?.message ||
          (isBangla ? 'আমন্ত্রণ গ্রহণ করা যায়নি।' : 'Could not accept the invite.')
      );
    } finally {
      setJoinBusy(false);
    }
  };

  /* ---------- composer (text + photos, same upload flow as feed) ---------- */
  const handleFilesSelected = (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    if (mediaItems.length + files.length > 4) {
      toast.error(
        isBangla ? 'একটি পোস্টে সর্বোচ্চ ৪টি ছবি যোগ করা যাবে।' : 'Maximum 4 images per post.'
      );
      return;
    }
    const nextItems = [];
    for (const file of files) {
      if (!file.type.startsWith('image/')) {
        toast.error(isBangla ? 'শুধু ছবির ফাইল আপলোড করুন।' : 'Only image files are allowed.');
        continue;
      }
      if (file.size > 10 * 1024 * 1024) {
        toast.error(
          isBangla ? 'প্রতিটি ছবি ১০ মেগাবাইটের কম হতে হবে।' : 'Each image must be under 10 MB.'
        );
        continue;
      }
      const url = URL.createObjectURL(file);
      blobUrlsRef.current.add(url);
      nextItems.push({
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        url,
        file,
        alt: file.name,
        uploaded: null,
      });
    }
    setMediaItems((prev) => [...prev, ...nextItems]);
  };

  const removeMediaItem = (id) => {
    setMediaItems((prev) => {
      const target = prev.find((m) => m.id === id);
      if (target?.url.startsWith('blob:')) {
        URL.revokeObjectURL(target.url);
        blobUrlsRef.current.delete(target.url);
      }
      return prev.filter((m) => m.id !== id);
    });
  };

  const handleCreatePost = async (e) => {
    e.preventDefault();
    const content = composer.trim();
    if (!content && mediaItems.length === 0) return;
    if (!content) {
      toast.error(
        isBangla
          ? 'ছবির সঙ্গে কিছু লিখুন (ক্যাপশন ছাড়া পোস্ট করা যায় না)।'
          : 'Add a caption — a photo post still needs some text.'
      );
      return;
    }
    setIsPosting(true);
    try {
      // Upload only files without a cached result; a retry after a
      // failed create never re-uploads the same photo.
      let media;
      if (mediaItems.length > 0) {
        const pendingUploads = mediaItems.filter((m) => !m.uploaded && m.file);
        const freshById = {};
        if (pendingUploads.length > 0) {
          setUploadProgress(0);
          const uploaded = await postsApi.uploadMedia(
            pendingUploads.map((m) => m.file),
            setUploadProgress
          );
          pendingUploads.forEach((item, i) => {
            if (uploaded[i]) freshById[item.id] = { ...uploaded[i], alt: item.alt || '' };
          });
          setMediaItems((prev) =>
            prev.map((m) => (freshById[m.id] ? { ...m, uploaded: freshById[m.id] } : m))
          );
        }
        media = mediaItems.map((m) => m.uploaded || freshById[m.id]).filter(Boolean);
      }
      const post = await communityGroupsApi.createPost(group.slug, {
        content,
        ...(media?.length ? { media } : {}),
      });
      setComposer('');
      blobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
      blobUrlsRef.current.clear();
      setMediaItems([]);
      if (post?.id) {
        const withAuthor =
          !post.author?.fullName && currentUser
            ? {
                ...post,
                author: {
                  id: currentUser.id,
                  fullName: currentUser.fullName,
                  username: currentUser.username,
                  avatarUrl: currentUser.avatarUrl || '',
                },
              }
            : post;
        prependExternalPost('communityGroup', withAuthor);
        if (withAuthor.status === 'pending') {
          setPendingMeta((prev) => ({ ...prev, total: prev.total + 1 }));
        }
      }
      toast.success(
        post?.status === 'pending'
          ? isBangla
            ? 'পোস্ট পাঠানো হয়েছে। অনুমোদনের পর সবার কাছে প্রকাশিত হবে।'
            : 'Post submitted. It will appear once approved.'
          : isBangla
            ? 'পোস্ট প্রকাশিত হয়েছে!'
            : 'Post published!'
      );
    } catch (err) {
      toast.error(
        err?.code === 'CLOUDINARY_NOT_CONFIGURED'
          ? isBangla
            ? 'ছবি আপলোড এখনো চালু হয়নি (Cloudinary সেটআপ বাকি)। ছবি সরিয়ে শুধু লেখা প্রকাশ করুন।'
            : 'Photo upload is not configured yet (Cloudinary setup pending). Remove images to publish text only.'
          : err?.message || (isBangla ? 'পোস্ট করা যায়নি।' : 'Could not post.')
      );
    } finally {
      setIsPosting(false);
      setUploadProgress(null);
    }
  };

  /* ---------- post actions ---------- */
  const handleTogglePin = async (post) => {
    const next = !post.isPinned;
    const { isPinned } = await communityGroupsApi.togglePinPost(
      group.slug,
      post.id,
      next
    );
    const applied = isPinned ?? next;
    patchPostEverywhere(post.id, { isPinned: applied, pinnedInGroup: applied });
    toast.success(
      applied
        ? isBangla
          ? 'পোস্ট পিন করা হয়েছে।'
          : 'Post pinned.'
        : isBangla
          ? 'পোস্ট আনপিন করা হয়েছে।'
          : 'Post unpinned.'
    );
  };

  const handleApprovePost = async (post) => {
    setPostActionBusyId(post.id);
    try {
      const updated = await communityGroupsApi.approvePost(group.slug, post.id);
      // The approve response carries no comment thread; never let its
      // empty comments[] wipe the locally loaded one.
      const { comments: _ignored, ...updatedFields } = updated?.id ? updated : {};
      patchPostEverywhere(post.id, (p) => {
        const pinned = Boolean(
          p.isPinned || p.pinnedInGroup || updatedFields.isPinned || updatedFields.pinnedInGroup
        );
        return {
          ...updatedFields,
          status: 'published',
          isPinned: pinned,
          pinnedInGroup: pinned,
        };
      });
      setPendingMeta((prev) => ({ ...prev, total: Math.max(0, prev.total - 1) }));
      toast.success(isBangla ? 'পোস্ট অনুমোদিত ও প্রকাশিত হয়েছে।' : 'Post approved and published.');
    } catch (err) {
      toast.error(
        err?.message || (isBangla ? 'পোস্ট অনুমোদন করা যায়নি।' : 'Could not approve the post.')
      );
    } finally {
      setPostActionBusyId('');
    }
  };

  /* ---------- member actions ---------- */
  const dropFromList = (setter, memberId) =>
    setter((prev) =>
      prev
        ? {
            ...prev,
            items: prev.items.filter((m) => m.id !== memberId),
            total: Math.max(0, prev.total - 1),
          }
        : prev
    );

  const memberAction = async (member, action) => {
    setMemberBusyId(member.id);
    try {
      if (action === 'approve') {
        await communityGroupsApi.updateMember(group.slug, member.id, { status: 'active' });
        dropFromList(setPendingMembers, member.id);
        toast.success(isBangla ? 'সদস্যপদ অনুমোদিত হয়েছে।' : 'Member approved.');
        loadActiveMembers(debouncedMemberQuery);
        loadGroup().catch(() => {});
      } else if (action === 'unban') {
        // Unban removes the membership entirely — they must rejoin.
        await communityGroupsApi.updateMember(group.slug, member.id, { status: 'active' });
        dropFromList(setBannedMembers, member.id);
        toast.success(
          isBangla
            ? 'নিষেধাজ্ঞা তুলে নেওয়া হয়েছে। তিনি এখন আবার গ্রুপে যোগ দিতে পারবেন।'
            : 'Ban lifted. They can now rejoin the group.'
        );
      } else if (action === 'promote') {
        await communityGroupsApi.updateMember(group.slug, member.id, { role: 'moderator' });
        toast.success(isBangla ? 'মডারেটর করা হয়েছে।' : 'Promoted to moderator.');
        loadActiveMembers(debouncedMemberQuery);
      } else if (action === 'demote') {
        await communityGroupsApi.updateMember(group.slug, member.id, { role: 'member' });
        toast.success(
          member.role === 'admin'
            ? isBangla
              ? 'অ্যাডমিন পদ সরানো হয়েছে।'
              : 'Admin role removed.'
            : isBangla
              ? 'মডারেটর পদ সরানো হয়েছে।'
              : 'Moderator role removed.'
        );
        loadActiveMembers(debouncedMemberQuery);
      } else if (action === 'makeAdmin') {
        await communityGroupsApi.updateMember(group.slug, member.id, { role: 'admin' });
        toast.success(isBangla ? 'অ্যাডমিন করা হয়েছে।' : 'Promoted to admin.');
        loadActiveMembers(debouncedMemberQuery);
      }
    } catch (err) {
      toast.error(err?.message || (isBangla ? 'কাজটি করা যায়নি।' : 'Action failed.'));
    } finally {
      setMemberBusyId('');
    }
  };

  const handleNotifSettingChange = async (value) => {
    if (!currentUser || notifBusy) return;
    const previous = notifSetting;
    setNotifSetting(value);
    setNotifBusy(true);
    try {
      await communityGroupsApi.setNotificationSetting(group.slug, currentUser.id, value);
      toast.success(
        isBangla ? 'নোটিফিকেশন সেটিং সংরক্ষিত হয়েছে।' : 'Notification setting saved.'
      );
    } catch (err) {
      setNotifSetting(previous);
      toast.error(
        err?.message ||
          (isBangla ? 'সেটিং সংরক্ষণ করা যায়নি।' : 'Could not save the setting.')
      );
    } finally {
      setNotifBusy(false);
    }
  };

  const handleConfirm = async () => {
    if (!confirm) return;
    setConfirmBusy(true);
    try {
      if (confirm.type === 'leave') {
        await communityGroupsApi.leave(group.slug);
        toast.success(isBangla ? 'গ্রুপ ছেড়ে দিয়েছেন।' : 'You left the group.');
        setConfirm(null);
        await refreshAll();
      } else if (confirm.type === 'deleteGroup') {
        await communityGroupsApi.remove(group.slug);
        toast.success(isBangla ? 'গ্রুপ মুছে ফেলা হয়েছে।' : 'Group deleted.');
        navigate(ROUTES.COMMUNITY_GROUPS);
      } else if (confirm.type === 'removeMember') {
        await communityGroupsApi.removeMember(group.slug, confirm.member.id);
        toast.success(isBangla ? 'সদস্যকে সরানো হয়েছে।' : 'Member removed.');
        setConfirm(null);
        dropFromList(setActiveMembers, confirm.member.id);
        loadGroup().catch(() => {});
      } else if (confirm.type === 'rejectMember') {
        await communityGroupsApi.removeMember(group.slug, confirm.member.id);
        toast.success(isBangla ? 'অনুরোধ বাতিল করা হয়েছে।' : 'Request rejected.');
        setConfirm(null);
        dropFromList(setPendingMembers, confirm.member.id);
      } else if (confirm.type === 'banMember') {
        await communityGroupsApi.updateMember(group.slug, confirm.member.id, {
          status: 'banned',
        });
        toast.success(isBangla ? 'সদস্যকে নিষিদ্ধ করা হয়েছে।' : 'Member banned.');
        setConfirm(null);
        dropFromList(setActiveMembers, confirm.member.id);
        loadModMembers();
        loadGroup().catch(() => {});
      } else if (confirm.type === 'rejectPost') {
        await communityGroupsApi.rejectPost(group.slug, confirm.post.id);
        removePostLocally(confirm.post.id);
        setPendingMeta((prev) => ({ ...prev, total: Math.max(0, prev.total - 1) }));
        toast.success(isBangla ? 'পোস্টটি বাতিল করা হয়েছে।' : 'Post rejected.');
        setConfirm(null);
      } else if (confirm.type === 'transferOwnership') {
        await communityGroupsApi.transferOwnership(group.slug, confirm.member.id);
        toast.success(
          isBangla
            ? `গ্রুপের মালিকানা ${confirm.member.fullName}-কে দেওয়া হয়েছে।`
            : `Group ownership transferred to ${confirm.member.fullName}.`
        );
        setConfirm(null);
        await refreshAll();
      }
    } catch (err) {
      toast.error(err?.message || (isBangla ? 'কাজটি করা যায়নি।' : 'Action failed.'));
      setConfirm(null);
    } finally {
      setConfirmBusy(false);
    }
  };

  const confirmCopy = {
    leave: {
      title: isBangla ? 'গ্রুপ ছেড়ে দেবেন?' : 'Leave this group?',
      description: isBangla
        ? 'গ্রুপের পোস্ট আর দেখতে পারবেন না। পরে আবার যোগ দিতে পারবেন।'
        : 'You will no longer see group posts. You can join again later.',
      confirmLabel: isBangla ? 'ছেড়ে দিন' : 'Leave group',
    },
    deleteGroup: {
      title: isBangla ? 'গ্রুপটি মুছে ফেলবেন?' : 'Delete this group?',
      description: isBangla
        ? 'গ্রুপ ও এর সব পোস্ট স্থায়ীভাবে মুছে যাবে। এটি ফেরানো যাবে না।'
        : 'The group and all its posts will be permanently deleted.',
      confirmLabel: isBangla ? 'মুছে ফেলুন' : 'Delete group',
    },
    removeMember: {
      title: isBangla ? 'সদস্যকে সরাবেন?' : 'Remove this member?',
      description: confirm?.member
        ? isBangla
          ? `${confirm.member.fullName} আর এই গ্রুপের সদস্য থাকবেন না।`
          : `${confirm.member.fullName} will no longer be a member of this group.`
        : '',
      confirmLabel: isBangla ? 'সরান' : 'Remove',
    },
    rejectMember: {
      title: isBangla ? 'অনুরোধ বাতিল করবেন?' : 'Reject this request?',
      description: confirm?.member
        ? isBangla
          ? `${confirm.member.fullName}-এর যোগ দেওয়ার অনুরোধ বাতিল হবে।`
          : `${confirm.member.fullName}'s join request will be rejected.`
        : '',
      confirmLabel: isBangla ? 'বাতিল করুন' : 'Reject',
    },
    banMember: {
      title: isBangla ? 'সদস্যকে নিষিদ্ধ করবেন?' : 'Ban this member?',
      description: confirm?.member
        ? isBangla
          ? `${confirm.member.fullName} এই গ্রুপে আর যোগ দিতে পারবেন না।`
          : `${confirm.member.fullName} will not be able to rejoin this group.`
        : '',
      confirmLabel: isBangla ? 'নিষিদ্ধ করুন' : 'Ban',
    },
    rejectPost: {
      title: isBangla ? 'পোস্টটি বাতিল করবেন?' : 'Reject this post?',
      description: isBangla
        ? 'পোস্টটি মুছে যাবে এবং প্রকাশিত হবে না।'
        : 'The post will be deleted and never published.',
      confirmLabel: isBangla ? 'বাতিল করুন' : 'Reject post',
    },
    transferOwnership: {
      title: isBangla ? 'মালিকানা হস্তান্তর নিশ্চিত করুন' : 'Confirm ownership transfer',
      description: confirm?.member
        ? isBangla
          ? `${confirm.member.fullName} এই গ্রুপের নতুন মালিক হবেন। আপনি অ্যাডমিন হিসেবে থাকবেন, তবে মালিকানা ফেরত নিতে পারবেন না।`
          : `${confirm.member.fullName} will become the new owner of this group. You will stay on as an admin but cannot take ownership back.`
        : '',
      confirmLabel: isBangla ? 'হস্তান্তর করুন' : 'Transfer',
    },
  };

  const tabs = [
    { key: 'posts', label: isBangla ? 'পোস্ট' : 'Posts' },
    { key: 'about', label: isBangla ? 'সম্পর্কে' : 'About' },
    {
      key: 'members',
      label: `${isBangla ? 'সদস্য' : 'Members'}${group.memberCount ? ` (${group.memberCount})` : ''}`,
    },
  ];

  const joinButton = () => {
    if (group.myStatus === 'banned') {
      return (
        <Badge tone="danger">
          <Ban className="h-3.5 w-3.5" />
          {isBangla ? 'আপনি এই গ্রুপ থেকে নিষিদ্ধ' : 'You are banned from this group'}
        </Badge>
      );
    }
    if (group.myStatus === 'pending') {
      return (
        <span className="inline-flex items-center gap-2">
          <Badge tone="warning">
            <Clock className="h-3.5 w-3.5" />
            {statusLabel('pending', isBangla)}
          </Badge>
          <Button size="sm" variant="outline" onClick={() => setConfirm({ type: 'leave' })}>
            {isBangla ? 'অনুরোধ বাতিল' : 'Cancel request'}
          </Button>
        </span>
      );
    }
    if (group.myStatus === 'invited') {
      return (
        <span className="inline-flex items-center gap-2">
          <Badge tone="accent">{statusLabel('invited', isBangla)}</Badge>
          <Button size="sm" variant="primary" isLoading={joinBusy} onClick={handleAcceptInvite}>
            <Check className="h-4 w-4" />
            {isBangla ? 'আমন্ত্রণ গ্রহণ করুন' : 'Accept invite'}
          </Button>
        </span>
      );
    }
    if (active) {
      return (
        <span className="inline-flex flex-wrap items-center gap-2">
          <Badge tone="success">
            <Check className="h-3.5 w-3.5" />
            {isBangla ? 'সদস্য' : 'Joined'}
            {group.myRole ? ` · ${roleLabel(group.myRole, isBangla)}` : ''}
          </Badge>
          <Button size="sm" variant="outline" onClick={() => setInviteOpen(true)}>
            <UserPlus className="h-4 w-4" />
            {isBangla ? 'আমন্ত্রণ' : 'Invite'}
          </Button>
          {!owner && (
            <Button size="sm" variant="ghost" onClick={() => setConfirm({ type: 'leave' })}>
              {isBangla ? 'গ্রুপ ছাড়ুন' : 'Leave group'}
            </Button>
          )}
        </span>
      );
    }
    return (
      <Button size="sm" variant="primary" isLoading={joinBusy} onClick={handleJoin}>
        <UserPlus className="h-4 w-4" />
        {group.privacy === 'private'
          ? isBangla
            ? 'যোগ দিতে অনুরোধ করুন'
            : 'Request to join'
          : isBangla
            ? 'গ্রুপে যোগ দিন'
            : 'Join group'}
      </Button>
    );
  };

  const renderMemberRow = (member, { pending = false, banned = false } = {}) => {
    const isSelf = currentUser && String(member.id) === String(currentUser.id);
    const busy = memberBusyId === member.id;
    // Mods manage regular members; only admins manage moderators/admins;
    // the owner is never managed from here.
    const canManage =
      mod && !isSelf && member.role !== 'owner' && (admin || member.role === 'member');
    return (
      <div
        key={member.id}
        className="flex flex-wrap items-center gap-3 p-3 rounded-xl hover:bg-surface-muted/60 transition-colors"
      >
        <Avatar name={member.fullName} src={member.avatarUrl} size="md" />
        <div className="min-w-0 flex-1">
          {member.username ? (
            <Link
              to={`/members/${member.username}`}
              className="font-semibold text-ink hover:underline block truncate"
            >
              {member.fullName || member.username}
            </Link>
          ) : (
            <span className="font-semibold text-ink block truncate">{member.fullName}</span>
          )}
          <span className="text-xs text-ink-muted">
            {member.username ? `@${member.username}` : ''}
            {isSelf ? (isBangla ? ' · আপনি' : ' · You') : ''}
          </span>
        </div>
        <RoleBadge role={member.role} isBangla={isBangla} />
        {pending && <Badge tone="warning">{statusLabel('pending', isBangla)}</Badge>}
        {banned && <Badge tone="danger">{statusLabel('banned', isBangla)}</Badge>}

        {canManage && pending && (
          <span className="inline-flex gap-1.5">
            <Button
              size="sm"
              variant="primary"
              isLoading={busy}
              onClick={() => memberAction(member, 'approve')}
            >
              <Check className="h-3.5 w-3.5" />
              {isBangla ? 'অনুমোদন' : 'Approve'}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => setConfirm({ type: 'rejectMember', member })}
            >
              {isBangla ? 'বাতিল' : 'Reject'}
            </Button>
          </span>
        )}
        {canManage && banned && (
          <Button
            size="sm"
            variant="outline"
            isLoading={busy}
            onClick={() => memberAction(member, 'unban')}
          >
            {isBangla ? 'নিষেধাজ্ঞা তুলুন' : 'Unban'}
          </Button>
        )}
        {canManage && !pending && !banned && (
          <span className="inline-flex flex-wrap gap-1.5">
            {admin && member.role === 'member' && (
              <Button
                size="sm"
                variant="outline"
                isLoading={busy}
                onClick={() => memberAction(member, 'promote')}
              >
                {isBangla ? 'মডারেটর করুন' : 'Make moderator'}
              </Button>
            )}
            {admin && member.role === 'moderator' && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  isLoading={busy}
                  onClick={() => memberAction(member, 'makeAdmin')}
                >
                  {isBangla ? 'অ্যাডমিন করুন' : 'Make admin'}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => memberAction(member, 'demote')}
                >
                  {isBangla ? 'মডারেটর সরান' : 'Remove moderator'}
                </Button>
              </>
            )}
            {admin && member.role === 'admin' && owner && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => memberAction(member, 'demote')}
              >
                {isBangla ? 'অ্যাডমিন সরান' : 'Remove admin'}
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => setConfirm({ type: 'removeMember', member })}
            >
              <UserMinus className="h-3.5 w-3.5" />
              {isBangla ? 'সরান' : 'Remove'}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={busy}
              onClick={() => setConfirm({ type: 'banMember', member })}
            >
              <Ban className="h-3.5 w-3.5" />
              {isBangla ? 'নিষিদ্ধ' : 'Ban'}
            </Button>
          </span>
        )}
      </div>
    );
  };

  const renderGroupPost = (post, { pending = false } = {}) => (
    <div key={post.id} className="space-y-2">
      <PostCard
        post={post}
        canPin={mod && !pending}
        onTogglePin={handleTogglePin}
        onReport={(p) => setReportTarget({ type: 'post', post: p })}
        groupViewerRole={active ? (owner ? 'owner' : group.myRole || 'member') : null}
        groupOwnerId={group.ownerId}
        groupMemberRoles={groupMemberRoles}
        isGroupMember={active}
      />
      {pending && mod && (
        <div className="flex flex-wrap items-center gap-2 px-1">
          <Badge tone="warning">
            <Clock className="h-3 w-3" />
            {isBangla ? 'অনুমোদনের অপেক্ষায়' : 'Pending approval'}
          </Badge>
          <Button
            size="sm"
            variant="primary"
            isLoading={postActionBusyId === post.id}
            onClick={() => handleApprovePost(post)}
          >
            <Check className="h-3.5 w-3.5" />
            {isBangla ? 'অনুমোদন করুন' : 'Approve'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={postActionBusyId === post.id}
            onClick={() => setConfirm({ type: 'rejectPost', post })}
          >
            <X className="h-3.5 w-3.5" />
            {isBangla ? 'বাতিল করুন' : 'Reject'}
          </Button>
        </div>
      )}
    </div>
  );

  const ownerName =
    group.owner?.fullName ||
    (activeMembers?.items || []).find((m) => m.role === 'owner')?.fullName ||
    '';

  return (
    <>
      <Helmet>
        <title>{`${group.name} — ${isBangla ? 'পাঠশালা CBS' : 'Pathshala CBS'}`}</title>
      </Helmet>

      <div className="space-y-5 max-w-4xl">
        <Link
          to={ROUTES.COMMUNITY_GROUPS}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-secondary hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          {isBangla ? 'সব গ্রুপ' : 'All groups'}
        </Link>

        {/* Header */}
        <Card className="overflow-hidden">
          {group.coverUrl ? (
            <img
              src={group.coverUrl}
              alt=""
              className="h-44 sm:h-56 w-full object-cover bg-surface-muted"
            />
          ) : (
            <div className="h-36 sm:h-44 w-full bg-gradient-to-br from-primary/80 via-secondary/70 to-accent/60 flex items-center justify-center">
              <Users className="h-14 w-14 text-white/80" />
            </div>
          )}
          <div className="p-5 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <h1 className="text-2xl font-bold text-ink break-words">{group.name}</h1>
                <p className="text-sm text-ink-muted mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="inline-flex items-center gap-1">
                    {group.privacy === 'private' ? (
                      <Lock className="h-3.5 w-3.5" />
                    ) : (
                      <Globe className="h-3.5 w-3.5" />
                    )}
                    {privacyLabel(group.privacy, isBangla)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3.5 w-3.5" />
                    {group.memberCount} {isBangla ? 'জন সদস্য' : 'members'}
                  </span>
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {joinButton()}
                {admin && (
                  <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
                    <Pencil className="h-4 w-4" />
                    {isBangla ? 'সম্পাদনা' : 'Edit'}
                  </Button>
                )}
                {owner && (
                  <>
                    <Button size="sm" variant="outline" onClick={() => setTransferOpen(true)}>
                      <Crown className="h-4 w-4" />
                      {isBangla ? 'মালিকানা হস্তান্তর' : 'Transfer ownership'}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setConfirm({ type: 'deleteGroup' })}
                    >
                      <Trash2 className="h-4 w-4 text-danger" />
                      {isBangla ? 'মুছে ফেলুন' : 'Delete'}
                    </Button>
                  </>
                )}
                {!owner && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setReportTarget({ type: 'group' })}
                  >
                    <Flag className="h-4 w-4" />
                    {isBangla ? 'রিপোর্ট' : 'Report'}
                  </Button>
                )}
              </div>
            </div>
            {group.description && (
              <p className="text-sm text-ink-muted leading-relaxed">{group.description}</p>
            )}
            {active && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <label
                  htmlFor="group-notif-setting"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted"
                >
                  <Bell className="h-3.5 w-3.5" />
                  {isBangla ? 'গ্রুপ নোটিফিকেশন' : 'Group notifications'}
                </label>
                <select
                  id="group-notif-setting"
                  value={notifSetting || 'all'}
                  disabled={notifBusy}
                  onChange={(e) => handleNotifSettingChange(e.target.value)}
                  className="h-8 px-2.5 rounded-xl border border-line bg-surface text-xs font-medium text-ink disabled:opacity-60"
                >
                  {NOTIFICATION_SETTINGS.map((option) => (
                    <option key={option.value} value={option.value}>
                      {isBangla ? option.bn : option.en}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          {!isPrivatePreview && (
            <div className="px-5 border-t border-line flex gap-1 overflow-x-auto" role="tablist">
              {tabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === item.key}
                  onClick={() => setTab(item.key)}
                  className={cn(
                    'px-4 py-3 text-sm font-semibold whitespace-nowrap border-b-2 -mb-px transition-colors cursor-pointer',
                    tab === item.key
                      ? 'border-primary text-primary'
                      : 'border-transparent text-ink-muted hover:text-ink'
                  )}
                >
                  {item.label}
                  {item.key === 'posts' && mod && pendingMeta.total > 0 && (
                    <span className="ml-1.5 min-w-[20px] h-5 px-1 rounded-full bg-danger text-white text-[11px] font-bold inline-flex items-center justify-center align-middle">
                      {pendingMeta.total}
                    </span>
                  )}
                  {item.key === 'members' && mod && (pendingMembers?.total || 0) > 0 && (
                    <span className="ml-1.5 min-w-[20px] h-5 px-1 rounded-full bg-danger text-white text-[11px] font-bold inline-flex items-center justify-center align-middle">
                      {pendingMembers.total}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </Card>

        {isPrivatePreview ? (
          /* Private group, non-member: preview + request/invite only. */
          <Card className="p-6 space-y-4 text-center">
            <span className="mx-auto h-14 w-14 rounded-full bg-warning/15 text-amber-600 dark:text-amber-300 inline-flex items-center justify-center">
              <Lock className="h-7 w-7" />
            </span>
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-ink">
                {isBangla ? 'এটি একটি প্রাইভেট গ্রুপ' : 'This is a private group'}
              </h2>
              <p className="text-sm text-ink-muted leading-relaxed max-w-md mx-auto">
                {group.myStatus === 'invited'
                  ? isBangla
                    ? 'আপনাকে এই গ্রুপে আমন্ত্রণ জানানো হয়েছে। আমন্ত্রণ গ্রহণ করলেই পোস্ট দেখতে ও করতে পারবেন।'
                    : 'You have been invited to this group. Accept the invite to see and make posts.'
                  : group.myStatus === 'pending'
                    ? isBangla
                      ? 'আপনার যোগ দেওয়ার অনুরোধ পাঠানো হয়েছে। অ্যাডমিন অনুমোদন করলেই গ্রুপের পোস্ট দেখতে পারবেন।'
                      : 'Your join request has been sent. You will see group posts once an admin approves.'
                    : group.myStatus === 'banned'
                      ? isBangla
                        ? 'আপনাকে এই গ্রুপ থেকে নিষিদ্ধ করা হয়েছে।'
                        : 'You have been banned from this group.'
                      : isBangla
                        ? 'শুধু সদস্যরাই এই গ্রুপের পোস্ট ও সদস্য তালিকা দেখতে পারেন। যোগ দিতে অনুরোধ পাঠান।'
                        : 'Only members can see this group’s posts and member list. Send a request to join.'}
              </p>
            </div>
            {rulesLines(group.rules).length > 0 && (
              <div className="text-left max-w-md mx-auto space-y-1.5">
                <h3 className="text-sm font-semibold text-ink">
                  {isBangla ? 'গ্রুপের নিয়ম' : 'Group rules'}
                </h3>
                <ol className="list-decimal pl-5 space-y-1 text-sm text-ink-muted">
                  {rulesLines(group.rules).map((rule, i) => (
                    <li key={i}>{rule}</li>
                  ))}
                </ol>
              </div>
            )}
          </Card>
        ) : tab === 'posts' ? (
          <div className="space-y-4">
            {active ? (
              <Card className="p-4 space-y-3">
                <form onSubmit={handleCreatePost} className="space-y-3">
                  <div className="flex items-start gap-3">
                    <Avatar
                      name={currentUser?.fullName}
                      src={currentUser?.avatarUrl}
                      size="md"
                    />
                    <textarea
                      value={composer}
                      onChange={(e) => setComposer(e.target.value)}
                      rows={3}
                      placeholder={
                        isBangla ? 'গ্রুপে কিছু লিখুন…' : 'Write something to the group…'
                      }
                      className="flex-1 p-3 rounded-xl border border-line bg-surface text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-secondary/25 focus:border-secondary resize-y"
                    />
                  </div>
                  {mediaItems.length > 0 && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {mediaItems.map((item) => (
                        <div
                          key={item.id}
                          className="relative rounded-xl overflow-hidden border border-line h-24"
                        >
                          <img src={item.url} alt={item.alt} className="w-full h-full object-cover" />
                          <button
                            type="button"
                            onClick={() => removeMediaItem(item.id)}
                            aria-label="Remove image"
                            className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-slate-900/75 text-white inline-flex items-center justify-center cursor-pointer"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-3">
                      <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-line bg-surface hover:bg-surface-muted text-xs font-medium text-ink cursor-pointer">
                        <ImagePlus className="h-4 w-4 text-secondary" />
                        <span>{isBangla ? 'ছবি' : 'Photos'}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          multiple
                          className="sr-only"
                          onChange={handleFilesSelected}
                        />
                      </label>
                      <span className="text-xs text-ink-muted">
                        {uploadProgress !== null
                          ? isBangla
                            ? `ছবি আপলোড হচ্ছে… ${uploadProgress}%`
                            : `Uploading photos… ${uploadProgress}%`
                          : group.postApproval && !mod
                            ? isBangla
                              ? 'পোস্ট অনুমোদনের পর প্রকাশিত হবে।'
                              : 'Posts appear after approval.'
                            : ''}
                      </span>
                    </span>
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      isLoading={isPosting}
                      disabled={!composer.trim() && mediaItems.length === 0}
                    >
                      <Send className="h-4 w-4" />
                      {isBangla ? 'পোস্ট করুন' : 'Post'}
                    </Button>
                  </div>
                </form>
              </Card>
            ) : (
              <Card className="p-4 flex flex-wrap items-center justify-between gap-3">
                <p className="text-sm text-ink-muted">
                  {isBangla ? 'পোস্ট করতে গ্রুপে যোগ দিন।' : 'Join the group to post.'}
                </p>
                {joinButton()}
              </Card>
            )}

            {postsStatus === 'loading' || postsStatus === 'idle' ? (
              <LoadingState rows={2} />
            ) : postsStatus === 'error' ? (
              <ErrorState error={postsError} onRetry={() => setPostsStatus('idle')} />
            ) : (
              <>
                {mod && pendingPosts.length > 0 && (
                  <section className="space-y-3" aria-label={isBangla ? 'অনুমোদনের অপেক্ষায় থাকা পোস্ট' : 'Pending posts'}>
                    <h2 className="text-base font-bold text-ink flex items-center gap-2">
                      <Clock className="h-4 w-4 text-amber-600 dark:text-amber-300" />
                      {isBangla ? 'অনুমোদনের অপেক্ষায় থাকা পোস্ট' : 'Pending posts'} (
                      {pendingMeta.total || pendingPosts.length})
                    </h2>
                    {pendingPosts.map((post) => renderGroupPost(post, { pending: true }))}
                    {pendingMeta.hasMore && (
                      <div className="flex justify-center">
                        <Button
                          variant="outline"
                          size="sm"
                          isLoading={loadingMorePending}
                          onClick={loadMorePendingPosts}
                        >
                          {isBangla ? 'আরও অপেক্ষমাণ পোস্ট দেখুন' : 'Load more pending posts'}
                        </Button>
                      </div>
                    )}
                  </section>
                )}
                {!mod && myPendingPosts.length > 0 && (
                  <section className="space-y-3" aria-label={isBangla ? 'আমার অপেক্ষমাণ পোস্ট' : 'My pending posts'}>
                    <h2 className="text-base font-bold text-ink flex items-center gap-2">
                      <Clock className="h-4 w-4 text-amber-600 dark:text-amber-300" />
                      {isBangla ? 'আপনার পোস্ট অনুমোদনের অপেক্ষায়' : 'Your posts awaiting approval'}
                    </h2>
                    {myPendingPosts.map((post) => renderGroupPost(post, { pending: true }))}
                  </section>
                )}

                {publishedPosts.length === 0 ? (
                  <EmptyListState
                    title={isBangla ? 'এখনো কোনো পোস্ট নেই' : 'No posts yet'}
                    description={
                      active
                        ? isBangla
                          ? 'প্রথম পোস্টটি আপনিই করুন!'
                          : 'Be the first to post!'
                        : isBangla
                          ? 'গ্রুপে যোগ দিয়ে আলোচনা শুরু করুন।'
                          : 'Join the group to start the discussion.'
                    }
                  />
                ) : (
                  <>
                    {publishedPosts.map((post) => renderGroupPost(post))}
                    {postsMeta.hasMore && (
                      <div className="flex justify-center">
                        <Button
                          variant="outline"
                          size="sm"
                          isLoading={loadingMorePosts}
                          onClick={loadMorePosts}
                        >
                          {isBangla ? 'আরও পোস্ট দেখুন' : 'Load more posts'}
                        </Button>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        ) : tab === 'about' ? (
          <Card className="p-5 space-y-5">
            <section className="space-y-1.5">
              <h2 className="text-base font-bold text-ink flex items-center gap-2">
                <Info className="h-5 w-5 text-primary" />
                {isBangla ? 'গ্রুপ সম্পর্কে' : 'About this group'}
              </h2>
              <p className="text-sm text-ink-muted leading-relaxed whitespace-pre-wrap">
                {group.description ||
                  (isBangla ? 'কোনো বিবরণ দেওয়া হয়নি।' : 'No description provided.')}
              </p>
            </section>
            <section className="space-y-1.5">
              <h3 className="text-sm font-semibold text-ink">
                {privacyLabel(group.privacy, isBangla)}
              </h3>
              <p className="text-sm text-ink-muted leading-relaxed">
                {group.privacy === 'private'
                  ? isBangla
                    ? 'শুধু সদস্যরাই পোস্ট দেখতে পারেন। যোগ দিতে অ্যাডমিনের অনুমোদন লাগে।'
                    : 'Only members can see posts. Joining needs admin approval.'
                  : isBangla
                    ? 'সবাই পোস্ট দেখতে পারেন এবং যে কেউ যোগ দিতে পারেন।'
                    : 'Anyone can see posts and anyone can join.'}
              </p>
              <p className="text-sm text-ink-muted">
                {group.postApproval
                  ? isBangla
                    ? 'সদস্যদের পোস্ট অনুমোদনের পর প্রকাশিত হয়।'
                    : 'Member posts are published after approval.'
                  : isBangla
                    ? 'সদস্যরা সরাসরি পোস্ট করতে পারেন।'
                    : 'Members can post directly.'}
              </p>
            </section>
            {rulesLines(group.rules).length > 0 && (
              <section className="space-y-1.5">
                <h3 className="text-sm font-semibold text-ink">
                  {isBangla ? 'গ্রুপের নিয়ম' : 'Group rules'}
                </h3>
                <ol className="list-decimal pl-5 space-y-1 text-sm text-ink-muted">
                  {rulesLines(group.rules).map((rule, i) => (
                    <li key={i}>{rule}</li>
                  ))}
                </ol>
              </section>
            )}
            <dl className="grid grid-cols-2 gap-3 text-sm">
              <div className="rounded-xl bg-surface-muted/60 p-3">
                <dt className="text-xs text-ink-muted">{isBangla ? 'সদস্য' : 'Members'}</dt>
                <dd className="font-bold text-ink">{group.memberCount}</dd>
              </div>
              {group.createdAt && (
                <div className="rounded-xl bg-surface-muted/60 p-3">
                  <dt className="text-xs text-ink-muted">
                    {isBangla ? 'তৈরি হয়েছে' : 'Created'}
                  </dt>
                  <dd className="font-bold text-ink">
                    {formatRelativeDate(group.createdAt, lang)}
                  </dd>
                </div>
              )}
              {ownerName && (
                <div className="rounded-xl bg-surface-muted/60 p-3">
                  <dt className="text-xs text-ink-muted">
                    {isBangla ? 'গ্রুপ মালিক' : 'Group owner'}
                  </dt>
                  <dd className="font-bold text-ink truncate">{ownerName}</dd>
                </div>
              )}
            </dl>
            <div className="flex flex-wrap gap-2">
              {owner && (
                <Button size="sm" variant="outline" onClick={() => setTransferOpen(true)}>
                  <Crown className="h-4 w-4" />
                  {isBangla ? 'মালিকানা হস্তান্তর করুন' : 'Transfer ownership'}
                </Button>
              )}
              {!owner && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setReportTarget({ type: 'group' })}
                >
                  <Flag className="h-4 w-4" />
                  {isBangla ? 'গ্রুপ রিপোর্ট করুন' : 'Report group'}
                </Button>
              )}
            </div>
          </Card>
        ) : (
          <div className="space-y-4">
            {mod && pendingMembers === null ? (
              <LoadingState rows={1} />
            ) : (
              mod &&
              pendingMembers.total > 0 && (
                <Card className="p-4 space-y-2 border-warning/40">
                  <h2 className="text-base font-bold text-ink flex items-center gap-2">
                    <Clock className="h-4 w-4 text-amber-600 dark:text-amber-300" />
                    {isBangla ? 'যোগ দেওয়ার অনুরোধ' : 'Join requests'} ({pendingMembers.total})
                  </h2>
                  <div className="divide-y divide-line/60">
                    {pendingMembers.items.map((m) => renderMemberRow(m, { pending: true }))}
                  </div>
                  {pendingMembers.hasMore && (
                    <div className="flex justify-center pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => loadMoreModMembers('pending')}
                      >
                        {isBangla ? 'আরও অনুরোধ দেখুন' : 'Load more requests'}
                      </Button>
                    </div>
                  )}
                </Card>
              )
            )}

            <Card className="p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-ink">
                  {isBangla ? 'সদস্যবৃন্দ' : 'Members'}
                  {activeMembers ? ` (${activeMembers.total})` : ''}
                </h2>
                {active && (
                  <Button size="sm" variant="outline" onClick={() => setInviteOpen(true)}>
                    <UserPlus className="h-4 w-4" />
                    {isBangla ? 'আমন্ত্রণ' : 'Invite'}
                  </Button>
                )}
              </div>
              <label className="relative block">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted pointer-events-none" />
                <input
                  type="search"
                  value={memberQuery}
                  onChange={(e) => setMemberQuery(e.target.value)}
                  placeholder={isBangla ? 'নাম বা ইউজারনেম দিয়ে সদস্য খুঁজুন...' : 'Search members by name or username...'}
                  className="w-full h-10 pl-10 pr-4 rounded-full bg-surface-muted text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-secondary/35"
                />
              </label>
              {activeMembers === null ? (
                <LoadingState rows={2} />
              ) : membersError ? (
                <ErrorState
                  error={membersError}
                  onRetry={() => loadActiveMembers(debouncedMemberQuery)}
                />
              ) : activeMembers.items.length === 0 ? (
                <EmptyListState
                  title={
                    debouncedMemberQuery.trim()
                      ? isBangla
                        ? 'খোঁজার সঙ্গে মিলে এমন সদস্য নেই'
                        : 'No members match your search'
                      : isBangla
                        ? 'কোনো সদস্য পাওয়া যায়নি'
                        : 'No members found'
                  }
                />
              ) : (
                <>
                  <div className="divide-y divide-line/60">
                    {[...activeMembers.items]
                      .sort((a, b) => {
                        const rank = { owner: 0, admin: 1, moderator: 2, member: 3 };
                        return (rank[a.role] ?? 3) - (rank[b.role] ?? 3);
                      })
                      .map((m) => renderMemberRow(m))}
                  </div>
                  {activeMembers.hasMore && (
                    <div className="flex justify-center pt-1">
                      <Button
                        variant="outline"
                        size="sm"
                        isLoading={loadingMoreMembers}
                        onClick={loadMoreMembers}
                      >
                        {isBangla ? 'আরও সদস্য দেখুন' : 'Load more members'}
                      </Button>
                    </div>
                  )}
                </>
              )}
            </Card>

            {mod && bannedMembers && bannedMembers.total > 0 && (
              <Card className="p-4 space-y-2">
                <h2 className="text-base font-bold text-ink flex items-center gap-2">
                  <Ban className="h-4 w-4 text-danger" />
                  {isBangla ? 'নিষিদ্ধ সদস্য' : 'Banned members'} ({bannedMembers.total})
                </h2>
                <div className="divide-y divide-line/60">
                  {bannedMembers.items.map((m) => renderMemberRow(m, { banned: true }))}
                </div>
                {bannedMembers.hasMore && (
                  <div className="flex justify-center pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => loadMoreModMembers('banned')}
                    >
                      {isBangla ? 'আরও দেখুন' : 'Load more'}
                    </Button>
                  </div>
                )}
              </Card>
            )}
          </div>
        )}

        {inviteOpen && (
          <InviteModal
            group={group}
            existingMemberIds={existingMemberIds}
            isBangla={isBangla}
            onClose={() => setInviteOpen(false)}
            onInvited={() => loadGroup().catch(() => {})}
          />
        )}
        {editOpen && (
          <EditGroupModal
            group={group}
            isBangla={isBangla}
            onClose={() => setEditOpen(false)}
            onSaved={(updated) => {
              if (updated?.slug && updated.slug !== group.slug) {
                navigate(`/community-groups/${encodeURIComponent(updated.slug)}`, {
                  replace: true,
                });
              } else {
                loadGroup().catch(() => {});
              }
            }}
          />
        )}
        {reportTarget && (
          <ReportModal
            target={reportTarget}
            group={group}
            isBangla={isBangla}
            onClose={() => setReportTarget(null)}
          />
        )}
        {transferOpen && (
          <TransferOwnershipModal
            group={group}
            currentUserId={currentUser?.id}
            isBangla={isBangla}
            onClose={() => setTransferOpen(false)}
            onPick={(member) => {
              setTransferOpen(false);
              setConfirm({ type: 'transferOwnership', member });
            }}
          />
        )}
        <ConfirmDialog
          open={Boolean(confirm)}
          title={confirm ? confirmCopy[confirm.type]?.title : ''}
          description={confirm ? confirmCopy[confirm.type]?.description : ''}
          confirmLabel={confirm ? confirmCopy[confirm.type]?.confirmLabel : ''}
          isLoading={confirmBusy}
          onConfirm={handleConfirm}
          onCancel={() => setConfirm(null)}
        />
      </div>
    </>
  );
}
