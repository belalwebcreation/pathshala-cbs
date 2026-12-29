import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { Globe, ImagePlus, Lock, Plus, Search, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { Avatar } from '@/components/common/Avatar';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { Card } from '@/components/common/Card';
import { Input, Textarea } from '@/components/forms/Input';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { PrivacyBadge, RoleBadge } from '@/components/groups/CommunityGroupBadges';
import { statusLabel } from '@/components/groups/communityGroupUi';
import { communityGroupsApi } from '@/services/api';
import { useTranslation } from '@/hooks/useTranslation';
import { useDebounce } from '@/hooks/useDebounce';
import { cn } from '@/utils/cn';

function GroupCard({ group, isBangla, onJoin, joinBusy }) {
  const detailTo = `/community-groups/${encodeURIComponent(group.slug)}`;
  const canJoin = !group.myStatus || group.myStatus === 'invited';
  return (
    <Card className="overflow-hidden flex flex-col">
      <Link to={detailTo} className="block shrink-0">
        {group.coverUrl ? (
          <img
            src={group.coverUrl}
            alt=""
            className="h-28 w-full object-cover bg-surface-muted"
            loading="lazy"
          />
        ) : (
          <div className="h-28 w-full bg-gradient-to-br from-primary/80 via-secondary/70 to-accent/60 flex items-center justify-center">
            <Users className="h-10 w-10 text-white/80" />
          </div>
        )}
      </Link>
      <div className="p-4 flex flex-col gap-2.5 flex-1">
        <div className="flex items-start gap-3">
          <Avatar name={group.name} size="md" className="-mt-8 ring-4 ring-surface rounded-full" />
          <div className="min-w-0 flex-1">
            <Link
              to={detailTo}
              className="font-bold text-ink hover:underline block truncate"
            >
              {group.name}
            </Link>
            <p className="text-xs text-ink-muted inline-flex items-center gap-1">
              <Users className="h-3.5 w-3.5" />
              {group.memberCount} {isBangla ? 'জন সদস্য' : 'members'}
            </p>
          </div>
        </div>
        {group.description && (
          <p className="text-sm text-ink-muted leading-relaxed line-clamp-2">
            {group.description}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-1.5 mt-auto pt-1">
          <PrivacyBadge privacy={group.privacy} isBangla={isBangla} />
          {group.myStatus === 'active' && group.myRole && (
            <RoleBadge role={group.myRole} isBangla={isBangla} />
          )}
          {group.myStatus && group.myStatus !== 'active' && (
            <Badge tone={group.myStatus === 'banned' ? 'danger' : 'warning'}>
              {statusLabel(group.myStatus, isBangla)}
            </Badge>
          )}
          <span className="ml-auto">
            {canJoin ? (
              <Button
                size="sm"
                variant="primary"
                isLoading={joinBusy}
                onClick={() => onJoin(group)}
              >
                {group.myStatus === 'invited'
                  ? isBangla
                    ? 'আমন্ত্রণ গ্রহণ করুন'
                    : 'Accept invite'
                  : group.privacy === 'private'
                    ? isBangla
                      ? 'যোগ দিতে অনুরোধ'
                      : 'Request to join'
                    : isBangla
                      ? 'যোগ দিন'
                      : 'Join group'}
              </Button>
            ) : (
              <Link
                to={detailTo}
                className="inline-flex items-center h-8 px-3 rounded-lg border border-line bg-surface text-xs font-medium text-ink hover:bg-surface-muted transition-colors"
              >
                {isBangla ? 'গ্রুপ দেখুন' : 'View group'}
              </Link>
            )}
          </span>
        </div>
      </div>
    </Card>
  );
}

function CreateGroupModal({ open, onClose, isBangla }) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [privacy, setPrivacy] = useState('public');
  const [rules, setRules] = useState('');
  const [postApproval, setPostApproval] = useState(false);
  const [isCreating, setIsCreating] = useState(false);
  const [coverFile, setCoverFile] = useState(null);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error(isBangla ? 'গ্রুপের নাম লিখুন।' : 'Enter a group name.');
      return;
    }
    setIsCreating(true);
    try {
      const group = await communityGroupsApi.create({
        name: name.trim(),
        description: description.trim(),
        privacy,
        rules: rules.trim(),
        postApproval,
      });
      if (coverFile && group?.slug) {
        try {
          await communityGroupsApi.uploadCover(group.slug, coverFile);
        } catch {
          toast.error(isBangla ? 'গ্রুপ তৈরি হয়েছে, কিন্তু কভার আপলোড হয়নি। পরে সম্পাদনা থেকে দিন।' : 'Group created, but the cover upload failed. Add it later from Edit.');
        }
      }
      toast.success(isBangla ? 'নতুন গ্রুপ তৈরি হয়েছে!' : 'Group created!');
      onClose?.();
      if (group?.slug) {
        navigate(`/community-groups/${encodeURIComponent(group.slug)}`);
      }
    } catch (err) {
      toast.error(
        err?.message ||
          (isBangla ? 'গ্রুপ তৈরি করা যায়নি।' : 'Could not create the group.')
      );
    } finally {
      setIsCreating(false);
    }
  };

  const privacyOptions = [
    {
      value: 'public',
      icon: Globe,
      title: isBangla ? 'পাবলিক' : 'Public',
      hint: isBangla
        ? 'সবাই গ্রুপ ও পোস্ট দেখতে পারবে, যে কেউ যোগ দিতে পারবে।'
        : 'Anyone can see the group and its posts, and anyone can join.',
    },
    {
      value: 'private',
      icon: Lock,
      title: isBangla ? 'প্রাইভেট' : 'Private',
      hint: isBangla
        ? 'শুধু সদস্যরাই পোস্ট দেখতে পারবে। যোগ দিতে অ্যাডমিনের অনুমোদন লাগবে।'
        : 'Only members can see posts. Joining needs admin approval.',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isBangla ? 'নতুন গ্রুপ তৈরি করুন' : 'Create a new group'}
        className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-2xl border border-line bg-surface p-5 space-y-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <span className="h-9 w-9 rounded-full bg-primary/10 text-primary inline-flex items-center justify-center">
            <Users className="h-5 w-5" />
          </span>
          <h2 className="flex-1 text-base font-bold text-ink">
            {isBangla ? 'নতুন গ্রুপ তৈরি করুন' : 'Create a New Group'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBangla ? 'বন্ধ করুন' : 'Close'}
            className="h-8 w-8 rounded-full inline-flex items-center justify-center text-ink-muted hover:bg-surface-muted cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            id="community-group-name"
            label={isBangla ? 'গ্রুপের নাম *' : 'Group name *'}
            placeholder={
              isBangla ? 'যেমন: কবিতা পাঠচক্র' : 'e.g., Poetry Reading Circle'
            }
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
          <div className="space-y-1.5">
            <span className="text-sm font-medium text-ink">{isBangla ? 'কভার ছবি (ঐচ্ছিক)' : 'Cover photo (optional)'}</span>
            <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-line p-3 text-sm text-ink hover:border-secondary">
              <ImagePlus className="h-4 w-4 text-primary" />
              <span className="truncate">{coverFile ? coverFile.name : (isBangla ? 'ছবি বেছে নিন' : 'Choose image')}</span>
              <input type="file" accept="image/*" className="hidden" onChange={(e)=>setCoverFile(e.target.files?.[0]||null)} />
            </label>
          </div>
          <Textarea
            id="community-group-desc"
            rows={3}
            label={isBangla ? 'বিবরণ' : 'Description'}
            placeholder={
              isBangla
                ? 'এই গ্রুপটি কী নিয়ে, কাদের জন্য…'
                : 'What is this group about, and who is it for…'
            }
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-ink">
              {isBangla ? 'গোপনীয়তা' : 'Privacy'}
            </legend>
            <div className="grid sm:grid-cols-2 gap-2">
              {privacyOptions.map((option) => {
                const Icon = option.icon;
                const active = privacy === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setPrivacy(option.value)}
                    aria-pressed={active}
                    className={cn(
                      'text-left rounded-xl border p-3 space-y-1 transition-colors cursor-pointer',
                      active
                        ? 'border-primary bg-primary/5 ring-1 ring-primary/40'
                        : 'border-line hover:border-secondary'
                    )}
                  >
                    <span className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                      <Icon className="h-4 w-4 text-primary" />
                      {option.title}
                    </span>
                    <span className="block text-xs text-ink-muted leading-relaxed">
                      {option.hint}
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <Textarea
            id="community-group-rules"
            rows={3}
            label={isBangla ? 'গ্রুপের নিয়ম' : 'Group rules'}
            hint={
              isBangla
                ? 'প্রতি লাইনে একটি করে নিয়ম লিখুন।'
                : 'One rule per line.'
            }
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
            <span>
              <span className="block text-sm font-medium text-ink">
                {isBangla ? 'পোস্ট অনুমোদন' : 'Post approval'}
              </span>
              <span className="block text-xs text-ink-muted leading-relaxed">
                {isBangla
                  ? 'সদস্যদের পোস্ট প্রকাশের আগে অ্যাডমিন/মডারেটরের অনুমোদন লাগবে।'
                  : 'Member posts need admin/moderator approval before they appear.'}
              </span>
            </span>
          </label>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {isBangla ? 'বাতিল' : 'Cancel'}
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={isCreating}
              disabled={!name.trim()}
            >
              {isBangla ? 'গ্রুপ তৈরি করুন' : 'Create Group'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}

const GROUPS_PAGE_SIZE = 12;

export function CommunityGroupsPage() {
  const { isBangla } = useTranslation();
  const [mine, setMine] = useState(null);
  const [discover, setDiscover] = useState(null);
  const [minePage, setMinePage] = useState(1);
  const [discoverPage, setDiscoverPage] = useState(1);
  const [mineHasMore, setMineHasMore] = useState(false);
  const [discoverHasMore, setDiscoverHasMore] = useState(false);
  const [loadingMoreScope, setLoadingMoreScope] = useState('');
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounce(query.trim(), 350);
  const [showCreate, setShowCreate] = useState(false);
  const [joinBusySlug, setJoinBusySlug] = useState('');

  const load = useCallback((q = '') => {
    setError(null);
    Promise.all([
      communityGroupsApi.listPage({ scope: 'mine', q, page: 1, limit: GROUPS_PAGE_SIZE }),
      communityGroupsApi.listPage({ scope: 'discover', q, page: 1, limit: GROUPS_PAGE_SIZE }),
    ])
      .then(([mineResult, discoverResult]) => {
        setMine(mineResult.items);
        setDiscover(discoverResult.items);
        setMinePage(1);
        setDiscoverPage(1);
        setMineHasMore(Boolean(mineResult.hasMore));
        setDiscoverHasMore(Boolean(discoverResult.hasMore));
      })
      .catch((e) => setError(e));
  }, []);

  const loadMore = async (scope) => {
    const isMine = scope === 'mine';
    const nextPage = (isMine ? minePage : discoverPage) + 1;
    setLoadingMoreScope(scope);
    try {
      const result = await communityGroupsApi.listPage({
        scope,
        q: debouncedQuery,
        page: nextPage,
        limit: GROUPS_PAGE_SIZE,
      });
      const prev = (isMine ? mine : discover) || [];
      const seen = new Set(prev.map((g) => g.slug));
      const fresh = result.items.filter((g) => !seen.has(g.slug));
      // A backend ignoring `page` returns the same rows; stop
      // offering Load More when nothing new arrived.
      const stillMore = Boolean(result.hasMore) && fresh.length > 0;
      if (isMine) {
        setMine([...prev, ...fresh]);
        setMinePage(nextPage);
        setMineHasMore(stillMore);
      } else {
        setDiscover([...prev, ...fresh]);
        setDiscoverPage(nextPage);
        setDiscoverHasMore(stillMore);
      }
    } catch (err) {
      toast.error(
        err?.message ||
          (isBangla ? 'আরও গ্রুপ লোড করা যায়নি।' : 'Could not load more groups.')
      );
    } finally {
      setLoadingMoreScope('');
    }
  };

  useEffect(() => {
    load(debouncedQuery);
  }, [load, debouncedQuery]);

  const handleJoin = async (group) => {
    setJoinBusySlug(group.slug);
    try {
      if (group.myStatus === 'invited') {
        try {
          await communityGroupsApi.acceptInvite(group.slug);
        } catch (err) {
          if (err?.status !== 404 && err?.status !== 405) throw err;
          await communityGroupsApi.join(group.slug);
        }
      } else {
        await communityGroupsApi.join(group.slug);
      }
      toast.success(
        group.myStatus !== 'invited' && group.privacy === 'private'
          ? isBangla
            ? 'যোগ দেওয়ার অনুরোধ পাঠানো হয়েছে।'
            : 'Join request sent.'
          : isBangla
            ? 'গ্রুপে যোগ দিয়েছেন!'
            : 'You joined the group!'
      );
      load(debouncedQuery);
    } catch (err) {
      toast.error(
        err?.message ||
          (isBangla ? 'যোগ দেওয়া যায়নি।' : 'Could not join the group.')
      );
    } finally {
      setJoinBusySlug('');
    }
  };

  const loading = mine === null && discover === null && !error;
  const mineSlugs = new Set((mine || []).map((g) => g.slug));
  // Discover may echo groups already joined/requested; those live above.
  const discoverOnly = (discover || []).filter((g) => !mineSlugs.has(g.slug));

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'গ্রুপসমূহ — পাঠশালা CBS' : 'Community Groups — Pathshala CBS'}
        </title>
      </Helmet>

      <div className="space-y-6 max-w-5xl">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-ink flex items-center gap-2">
              <Users className="h-6 w-6 text-primary" />
              {isBangla ? 'গ্রুপসমূহ' : 'Community Groups'}
            </h1>
            <p className="text-sm text-ink-muted mt-0.5">
              {isBangla
                ? 'পাঠচক্র, আলোচনা আর আড্ডার জন্য নিজের গ্রুপ তৈরি করুন বা পছন্দের গ্রুপে যোগ দিন।'
                : 'Create your own group for reading circles and discussion, or join one you like.'}
            </p>
          </div>
          <Button variant="primary" size="sm" onClick={() => setShowCreate(true)}>
            <Plus className="h-4 w-4" />
            <span>{isBangla ? 'নতুন গ্রুপ' : 'Create Group'}</span>
          </Button>
        </div>

        <label className="relative block max-w-md">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isBangla ? 'গ্রুপ খুঁজুন...' : 'Search groups...'}
            className="w-full h-10 pl-10 pr-4 rounded-full bg-surface border border-line text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-secondary/35"
          />
        </label>

        <CreateGroupModal
          open={showCreate}
          onClose={() => setShowCreate(false)}
          isBangla={isBangla}
        />

        {loading ? (
          <LoadingState rows={2} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => load(debouncedQuery)} />
        ) : (
          <>
            <section className="space-y-3">
              <h2 className="text-lg font-bold text-ink">
                {isBangla ? 'আপনার গ্রুপ' : 'Your groups'}
              </h2>
              {(mine || []).length === 0 ? (
                <EmptyListState
                  title={
                    isBangla ? 'আপনি এখনো কোনো গ্রুপে নেই' : 'You have not joined any group yet'
                  }
                  description={
                    isBangla
                      ? 'নিচ থেকে পছন্দের গ্রুপে যোগ দিন, অথবা নিজের গ্রুপ তৈরি করুন।'
                      : 'Join a group below, or create your own.'
                  }
                />
              ) : (
                <>
                  <div className="grid sm:grid-cols-2 gap-4">
                    {mine.map((group) => (
                      <GroupCard
                        key={group.slug}
                        group={group}
                        isBangla={isBangla}
                        onJoin={handleJoin}
                        joinBusy={joinBusySlug === group.slug}
                      />
                    ))}
                  </div>
                  {mineHasMore && (
                    <div className="flex justify-center pt-1">
                      <Button
                        variant="outline"
                        isLoading={loadingMoreScope === 'mine'}
                        onClick={() => loadMore('mine')}
                      >
                        {isBangla ? 'আরও গ্রুপ দেখুন' : 'Load more groups'}
                      </Button>
                    </div>
                  )}
                </>
              )}
            </section>

            <section className="space-y-3">
              <h2 className="text-lg font-bold text-ink">
                {isBangla ? 'আরও গ্রুপ খুঁজুন' : 'Discover groups'}
              </h2>
              {discoverOnly.length === 0 ? (
                <EmptyListState
                  title={isBangla ? 'আর কোনো গ্রুপ পাওয়া যায়নি' : 'No more groups found'}
                  description={
                    discoverHasMore
                      ? isBangla
                        ? 'এই পৃষ্ঠার গ্রুপগুলোতে আপনি ইতিমধ্যে আছেন — আরও দেখতে পরের পৃষ্ঠা লোড করুন।'
                        : 'You already belong to the groups on this page — load the next page to see more.'
                      : debouncedQuery
                        ? isBangla
                          ? 'অন্য নামে খুঁজে দেখুন।'
                          : 'Try a different search.'
                        : isBangla
                          ? 'প্রথম গ্রুপটি আপনিই তৈরি করুন!'
                          : 'Be the first to create a group!'
                  }
                  action={
                    discoverHasMore ? (
                      <Button
                        variant="outline"
                        size="sm"
                        isLoading={loadingMoreScope === 'discover'}
                        onClick={() => loadMore('discover')}
                      >
                        {isBangla ? 'আরও গ্রুপ দেখুন' : 'Load more groups'}
                      </Button>
                    ) : null
                  }
                />
              ) : (
                <>
                  <div className="grid sm:grid-cols-2 gap-4">
                    {discoverOnly.map((group) => (
                      <GroupCard
                        key={group.slug}
                        group={group}
                        isBangla={isBangla}
                        onJoin={handleJoin}
                        joinBusy={joinBusySlug === group.slug}
                      />
                    ))}
                  </div>
                  {discoverHasMore && (
                    <div className="flex justify-center pt-1">
                      <Button
                        variant="outline"
                        isLoading={loadingMoreScope === 'discover'}
                        onClick={() => loadMore('discover')}
                      >
                        {isBangla ? 'আরও গ্রুপ দেখুন' : 'Load more groups'}
                      </Button>
                    </div>
                  )}
                </>
              )}
            </section>
          </>
        )}
      </div>
    </>
  );
}
