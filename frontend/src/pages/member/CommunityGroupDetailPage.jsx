import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import {
  ArrowLeft,
  Ban,
  Check,
  Clock,
  Globe,
  Info,
  Lock,
  Pencil,
  Pin,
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
import {
  isActiveMember,
  isGroupAdmin,
  isGroupMod,
  privacyLabel,
  roleLabel,
  rulesLines,
  statusLabel,
} from '@/components/groups/communityGroupUi';
import { communityGroupsApi, conversationsApi } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';
import { cn, formatRelativeDate } from '@/utils/cn';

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
      toast.success(
        isBangla ? 'আমন্ত্রণ পাঠানো হয়েছে!' : 'Invitations sent!'
      );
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
              ? 'পোস্ট অনুমোদন লাগবে'
              : 'Require post approval'}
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

export function CommunityGroupDetailPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const { isBangla, lang } = useTranslation();
  const currentUser = useAuthStore((s) => s.user);

  const [group, setGroup] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('posts');
  const [posts, setPosts] = useState(null);
  const [postsMeta, setPostsMeta] = useState({ hasMore: false, nextCursor: null });
  const [postsError, setPostsError] = useState(null);
  const [members, setMembers] = useState(null);
  const [membersError, setMembersError] = useState(null);
  const [composer, setComposer] = useState('');
  const [isPosting, setIsPosting] = useState(false);
  const [joinBusy, setJoinBusy] = useState(false);
  const [memberBusyId, setMemberBusyId] = useState('');
  const [pinBusyId, setPinBusyId] = useState('');
  const [confirm, setConfirm] = useState(null); // { type, member? }
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);

  const loadGroup = useCallback(async () => {
    const data = await communityGroupsApi.getBySlug(slug);
    setGroup(data);
    return data;
  }, [slug]);

  const loadPosts = useCallback(async () => {
    setPostsError(null);
    try {
      const result = await communityGroupsApi.listPosts(slug, { limit: 20 });
      setPosts(result.items);
      setPostsMeta({ hasMore: result.hasMore, nextCursor: result.nextCursor });
    } catch (e) {
      setPosts([]);
      setPostsError(e);
    }
  }, [slug]);

  const loadMembers = useCallback(async () => {
    setMembersError(null);
    try {
      setMembers(await communityGroupsApi.listMembers(slug));
    } catch (e) {
      setMembers([]);
      setMembersError(e);
    }
  }, [slug]);

  useEffect(() => {
    let cancelled = false;
    setGroup(null);
    setError(null);
    setPosts(null);
    setMembers(null);
    setTab('posts');
    loadGroup().catch((e) => {
      if (!cancelled) setError(e);
    });
    return () => {
      cancelled = true;
    };
  }, [loadGroup]);

  const canViewContent =
    group && (group.privacy === 'public' || isActiveMember(group));

  useEffect(() => {
    if (!canViewContent) return;
    if (posts === null) loadPosts();
    if (members === null) loadMembers();
  }, [canViewContent, posts, members, loadPosts, loadMembers]);

  const sortedPosts = useMemo(() => {
    const list = [...(posts || [])];
    return list.sort((a, b) => {
      if (Boolean(a.isPinned) !== Boolean(b.isPinned)) return a.isPinned ? -1 : 1;
      return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
    });
  }, [posts]);

  const activeMembers = (members || []).filter((m) => m.status === 'active');
  const pendingMembers = (members || []).filter((m) => m.status === 'pending');
  const bannedMembers = (members || []).filter((m) => m.status === 'banned');
  const existingMemberIds = useMemo(
    () => new Set((members || []).map((m) => m.id)),
    [members]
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

  const mod = isGroupMod(group);
  const admin = isGroupAdmin(group);
  const active = isActiveMember(group);
  const isPrivatePreview = group.privacy === 'private' && !active;

  const refreshAll = async () => {
    await loadGroup().catch(() => {});
    setPosts(null);
    setMembers(null);
  };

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

  const handleCreatePost = async (e) => {
    e.preventDefault();
    const content = composer.trim();
    if (!content) return;
    setIsPosting(true);
    try {
      const post = await communityGroupsApi.createPost(group.slug, { content });
      setComposer('');
      if (post?.id) {
        setPosts((prev) => [post, ...(prev || [])]);
      } else {
        loadPosts();
      }
      toast.success(
        post?.status === 'pending' || group.postApproval
          ? isBangla
            ? 'পোস্ট পাঠানো হয়েছে। অনুমোদনের পর সবার কাছে প্রকাশিত হবে।'
            : 'Post submitted. It will appear once approved.'
          : isBangla
            ? 'পোস্ট প্রকাশিত হয়েছে!'
            : 'Post published!'
      );
    } catch (err) {
      toast.error(
        err?.message || (isBangla ? 'পোস্ট করা যায়নি।' : 'Could not post.')
      );
    } finally {
      setIsPosting(false);
    }
  };

  const loadMorePosts = async () => {
    if (!postsMeta.nextCursor) return;
    try {
      const result = await communityGroupsApi.listPosts(group.slug, {
        limit: 20,
        cursor: postsMeta.nextCursor,
      });
      setPosts((prev) => {
        const seen = new Set((prev || []).map((p) => p.id));
        return [...(prev || []), ...result.items.filter((p) => !seen.has(p.id))];
      });
      setPostsMeta({ hasMore: result.hasMore, nextCursor: result.nextCursor });
    } catch (err) {
      toast.error(err?.message || (isBangla ? 'আরও পোস্ট লোড করা যায়নি।' : 'Could not load more posts.'));
    }
  };

  const handleTogglePin = async (post) => {
    setPinBusyId(post.id);
    try {
      const { post: updated, isPinned } = await communityGroupsApi.togglePinPost(
        group.slug,
        post.id
      );
      setPosts((prev) =>
        (prev || []).map((p) =>
          p.id === post.id
            ? { ...p, ...(updated || {}), isPinned: isPinned ?? !p.isPinned }
            : p
        )
      );
      toast.success(
        (isPinned ?? !post.isPinned)
          ? isBangla
            ? 'পোস্ট পিন করা হয়েছে।'
            : 'Post pinned.'
          : isBangla
            ? 'পোস্ট আনপিন করা হয়েছে।'
            : 'Post unpinned.'
      );
    } catch (err) {
      toast.error(err?.message || (isBangla ? 'পিন করা যায়নি।' : 'Could not pin the post.'));
    } finally {
      setPinBusyId('');
    }
  };

  const memberAction = async (member, action) => {
    setMemberBusyId(member.id);
    try {
      if (action === 'approve') {
        await communityGroupsApi.updateMember(group.slug, member.id, { status: 'active' });
        toast.success(isBangla ? 'সদস্যপদ অনুমোদিত হয়েছে।' : 'Member approved.');
      } else if (action === 'unban') {
        await communityGroupsApi.updateMember(group.slug, member.id, { status: 'active' });
        toast.success(isBangla ? 'নিষেধাজ্ঞা তুলে নেওয়া হয়েছে।' : 'Member unbanned.');
      } else if (action === 'promote') {
        await communityGroupsApi.updateMember(group.slug, member.id, { role: 'moderator' });
        toast.success(isBangla ? 'মডারেটর করা হয়েছে।' : 'Promoted to moderator.');
      } else if (action === 'demote') {
        await communityGroupsApi.updateMember(group.slug, member.id, { role: 'member' });
        toast.success(isBangla ? 'মডারেটর পদ সরানো হয়েছে।' : 'Moderator role removed.');
      } else if (action === 'makeAdmin') {
        await communityGroupsApi.updateMember(group.slug, member.id, { role: 'admin' });
        toast.success(isBangla ? 'অ্যাডমিন করা হয়েছে।' : 'Promoted to admin.');
      }
      await loadMembers();
      loadGroup().catch(() => {});
    } catch (err) {
      toast.error(err?.message || (isBangla ? 'কাজটি করা যায়নি।' : 'Action failed.'));
    } finally {
      setMemberBusyId('');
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
        await loadMembers();
        loadGroup().catch(() => {});
      } else if (confirm.type === 'rejectMember') {
        await communityGroupsApi.removeMember(group.slug, confirm.member.id);
        toast.success(isBangla ? 'অনুরোধ বাতিল করা হয়েছে।' : 'Request rejected.');
        setConfirm(null);
        await loadMembers();
      } else if (confirm.type === 'banMember') {
        await communityGroupsApi.updateMember(group.slug, confirm.member.id, {
          status: 'banned',
        });
        toast.success(isBangla ? 'সদস্যকে নিষিদ্ধ করা হয়েছে।' : 'Member banned.');
        setConfirm(null);
        await loadMembers();
        loadGroup().catch(() => {});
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
          <Button
            size="sm"
            variant="outline"
            onClick={() => setConfirm({ type: 'leave' })}
          >
            {isBangla ? 'অনুরোধ বাতিল' : 'Cancel request'}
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
          {!admin && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setConfirm({ type: 'leave' })}
            >
              {isBangla ? 'গ্রুপ ছাড়ুন' : 'Leave group'}
            </Button>
          )}
        </span>
      );
    }
    return (
      <Button size="sm" variant="primary" isLoading={joinBusy} onClick={handleJoin}>
        <UserPlus className="h-4 w-4" />
        {group.myStatus === 'invited'
          ? isBangla
            ? 'আমন্ত্রণ গ্রহণ করুন'
            : 'Accept invite'
          : group.privacy === 'private'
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
    // Mods manage regular members; only admins manage moderators/admins.
    const canManage =
      mod && !isSelf && (admin || member.role === 'member');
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
            <span className="font-semibold text-ink block truncate">
              {member.fullName}
            </span>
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
                  <>
                    <Button size="sm" variant="outline" onClick={() => setEditOpen(true)}>
                      <Pencil className="h-4 w-4" />
                      {isBangla ? 'সম্পাদনা' : 'Edit'}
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
              </div>
            </div>
            {group.description && (
              <p className="text-sm text-ink-muted leading-relaxed">{group.description}</p>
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
                  {item.key === 'members' && mod && pendingMembers.length > 0 && (
                    <span className="ml-1.5 min-w-[20px] h-5 px-1 rounded-full bg-danger text-white text-[11px] font-bold inline-flex items-center justify-center align-middle">
                      {pendingMembers.length}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </Card>

        {isPrivatePreview ? (
          /* Private group, non-member: preview + request only. */
          <Card className="p-6 space-y-4 text-center">
            <span className="mx-auto h-14 w-14 rounded-full bg-warning/15 text-amber-600 dark:text-amber-300 inline-flex items-center justify-center">
              <Lock className="h-7 w-7" />
            </span>
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-ink">
                {isBangla ? 'এটি একটি প্রাইভেট গ্রুপ' : 'This is a private group'}
              </h2>
              <p className="text-sm text-ink-muted leading-relaxed max-w-md mx-auto">
                {group.myStatus === 'pending'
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
                        isBangla
                          ? 'গ্রুপে কিছু লিখুন…'
                          : 'Write something to the group…'
                      }
                      className="flex-1 p-3 rounded-xl border border-line bg-surface text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-secondary/25 focus:border-secondary resize-y"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-ink-muted">
                      {group.postApproval && !mod
                        ? isBangla
                          ? 'পোস্ট অনুমোদনের পর প্রকাশিত হবে।'
                          : 'Posts appear after approval.'
                        : ''}
                    </p>
                    <Button
                      type="submit"
                      variant="primary"
                      size="sm"
                      isLoading={isPosting}
                      disabled={!composer.trim()}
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
                  {isBangla
                    ? 'পোস্ট করতে গ্রুপে যোগ দিন।'
                    : 'Join the group to post.'}
                </p>
                {joinButton()}
              </Card>
            )}

            {posts === null ? (
              <LoadingState rows={2} />
            ) : postsError ? (
              <ErrorState error={postsError} onRetry={loadPosts} />
            ) : sortedPosts.length === 0 ? (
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
                {sortedPosts.map((post) => (
                  <Card key={post.id} className="p-4 space-y-3">
                    <div className="flex items-start gap-3">
                      <Avatar
                        name={post.author.fullName}
                        src={post.author.avatarUrl}
                        size="md"
                      />
                      <div className="min-w-0 flex-1">
                        {post.author.username ? (
                          <Link
                            to={`/members/${post.author.username}`}
                            className="font-semibold text-ink hover:underline block truncate"
                          >
                            {post.author.fullName}
                          </Link>
                        ) : (
                          <span className="font-semibold text-ink block truncate">
                            {post.author.fullName}
                          </span>
                        )}
                        <span className="text-xs text-ink-muted">
                          {post.author.username ? `@${post.author.username} · ` : ''}
                          {formatRelativeDate(post.createdAt, lang)}
                        </span>
                      </div>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {post.isPinned && (
                          <Badge tone="accent">
                            <Pin className="h-3 w-3" />
                            {isBangla ? 'পিন করা' : 'Pinned'}
                          </Badge>
                        )}
                        {post.status === 'pending' && (
                          <Badge tone="warning">
                            <Clock className="h-3 w-3" />
                            {isBangla ? 'অনুমোদনের অপেক্ষায়' : 'Pending approval'}
                          </Badge>
                        )}
                        {mod && (
                          <button
                            type="button"
                            disabled={pinBusyId === post.id}
                            onClick={() => handleTogglePin(post)}
                            title={
                              post.isPinned
                                ? isBangla
                                  ? 'আনপিন করুন'
                                  : 'Unpin post'
                                : isBangla
                                  ? 'পিন করুন'
                                  : 'Pin post'
                            }
                            aria-label={
                              post.isPinned
                                ? isBangla
                                  ? 'আনপিন করুন'
                                  : 'Unpin post'
                                : isBangla
                                  ? 'পিন করুন'
                                  : 'Pin post'
                            }
                            className={cn(
                              'h-8 w-8 rounded-full inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-60',
                              post.isPinned
                                ? 'bg-accent/20 text-accent-hover'
                                : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                            )}
                          >
                            <Pin className="h-4 w-4" />
                          </button>
                        )}
                      </span>
                    </div>
                    {post.content && (
                      <p className="text-sm text-ink leading-relaxed whitespace-pre-wrap break-words">
                        {post.content}
                      </p>
                    )}
                    {post.media?.length > 0 && (
                      <div
                        className={cn(
                          'grid gap-2',
                          post.media.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                        )}
                      >
                        {post.media.map((item) => (
                          <img
                            key={item.id}
                            src={item.url}
                            alt={item.alt || ''}
                            loading="lazy"
                            className="w-full rounded-xl object-cover bg-surface-muted max-h-96"
                          />
                        ))}
                      </div>
                    )}
                  </Card>
                ))}
                {postsMeta.hasMore && (
                  <div className="flex justify-center">
                    <Button variant="outline" size="sm" onClick={loadMorePosts}>
                      {isBangla ? 'আরও পোস্ট দেখুন' : 'Load more posts'}
                    </Button>
                  </div>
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
                <dt className="text-xs text-ink-muted">
                  {isBangla ? 'সদস্য' : 'Members'}
                </dt>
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
              {group.owner?.fullName && (
                <div className="rounded-xl bg-surface-muted/60 p-3">
                  <dt className="text-xs text-ink-muted">
                    {isBangla ? 'গ্রুপ অ্যাডমিন' : 'Group admin'}
                  </dt>
                  <dd className="font-bold text-ink truncate">{group.owner.fullName}</dd>
                </div>
              )}
            </dl>
          </Card>
        ) : (
          <div className="space-y-4">
            {members === null ? (
              <LoadingState rows={2} />
            ) : membersError ? (
              <ErrorState error={membersError} onRetry={loadMembers} />
            ) : (
              <>
                {mod && pendingMembers.length > 0 && (
                  <Card className="p-4 space-y-2 border-warning/40">
                    <h2 className="text-base font-bold text-ink flex items-center gap-2">
                      <Clock className="h-4 w-4 text-amber-600 dark:text-amber-300" />
                      {isBangla ? 'যোগ দেওয়ার অনুরোধ' : 'Join requests'} (
                      {pendingMembers.length})
                    </h2>
                    <div className="divide-y divide-line/60">
                      {pendingMembers.map((m) => renderMemberRow(m, { pending: true }))}
                    </div>
                  </Card>
                )}
                <Card className="p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-ink">
                      {isBangla ? 'সদস্যবৃন্দ' : 'Members'} ({activeMembers.length})
                    </h2>
                    {active && (
                      <Button size="sm" variant="outline" onClick={() => setInviteOpen(true)}>
                        <UserPlus className="h-4 w-4" />
                        {isBangla ? 'আমন্ত্রণ' : 'Invite'}
                      </Button>
                    )}
                  </div>
                  {activeMembers.length === 0 ? (
                    <EmptyListState
                      title={isBangla ? 'কোনো সদস্য পাওয়া যায়নি' : 'No members found'}
                    />
                  ) : (
                    <div className="divide-y divide-line/60">
                      {[...activeMembers]
                        .sort((a, b) => {
                          const rank = { admin: 0, moderator: 1, member: 2 };
                          return (rank[a.role] ?? 2) - (rank[b.role] ?? 2);
                        })
                        .map((m) => renderMemberRow(m))}
                    </div>
                  )}
                </Card>
                {mod && bannedMembers.length > 0 && (
                  <Card className="p-4 space-y-2">
                    <h2 className="text-base font-bold text-ink flex items-center gap-2">
                      <Ban className="h-4 w-4 text-danger" />
                      {isBangla ? 'নিষিদ্ধ সদস্য' : 'Banned members'} (
                      {bannedMembers.length})
                    </h2>
                    <div className="divide-y divide-line/60">
                      {bannedMembers.map((m) => renderMemberRow(m, { banned: true }))}
                    </div>
                  </Card>
                )}
              </>
            )}
          </div>
        )}

        {inviteOpen && (
          <InviteModal
            group={group}
            existingMemberIds={existingMemberIds}
            isBangla={isBangla}
            onClose={() => setInviteOpen(false)}
            onInvited={() => {
              setMembers(null);
              loadGroup().catch(() => {});
            }}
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
