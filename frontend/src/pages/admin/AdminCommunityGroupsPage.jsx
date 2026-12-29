import { useCallback, useEffect, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { Globe, Lock, Search, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { privacyLabel } from '@/components/groups/communityGroupUi';
import { adminApi, communityGroupsApi } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useTranslation } from '@/hooks/useTranslation';
import { useDebounce } from '@/hooks/useDebounce';
import { cn, formatRelativeDate } from '@/utils/cn';

const PAGE_SIZE = 20;
// Only site admin / super_admin may delete a community group; other
// admin-panel roles (moderator, community manager…) can browse only.
const DELETE_ROLES = ['super_admin', 'admin'];

export function AdminCommunityGroupsPage() {
  const { isBangla, lang } = useTranslation();
  const currentUser = useAuthStore((s) => s.user);
  const canDelete = DELETE_ROLES.includes(currentUser?.role);

  const [query, setQuery] = useState('');
  const [privacy, setPrivacy] = useState('');
  const [state, setState] = useState('all');
  const debouncedQuery = useDebounce(query, 300);
  const [page, setPage] = useState(null); // { items, page, hasMore, total }
  const [error, setError] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const searchSeq = useRef(0);

  const load = useCallback(async (q, privacyFilter = '', stateFilter = 'all') => {
    const seq = ++searchSeq.current;
    setError(null);
    try {
      const result = await adminApi.listCommunityGroups({
        search: q.trim(),
        privacy: privacyFilter,
        state: stateFilter,
        page: 1,
        limit: PAGE_SIZE,
      });
      if (seq !== searchSeq.current) return;
      setPage({
        items: result.items,
        page: result.meta.page,
        hasMore: result.meta.hasMore,
        total: result.meta.total,
      });
    } catch (err) {
      if (seq !== searchSeq.current) return;
      setPage({ items: [], page: 0, hasMore: false, total: 0 });
      setError(err);
    }
  }, []);

  useEffect(() => {
    load(debouncedQuery, privacy, state);
  }, [debouncedQuery, privacy, state, load]);

  const loadMore = async () => {
    if (!page?.hasMore || loadingMore) return;
    setLoadingMore(true);
    try {
      const result = await adminApi.listCommunityGroups({
        search: debouncedQuery.trim(),
        privacy,
        state,
        page: page.page + 1,
        limit: PAGE_SIZE,
      });
      setPage((prev) => {
        const seen = new Set((prev?.items || []).map((g) => g.id));
        return {
          items: [
            ...(prev?.items || []),
            ...result.items.filter((g) => !seen.has(g.id)),
          ],
          page: result.meta.page,
          hasMore: result.meta.hasMore,
          total: result.meta.total,
        };
      });
    } catch (err) {
      toast.error(err?.message || (isBangla ? 'আরও গ্রুপ লোড করা যায়নি।' : 'Could not load more groups.'));
    } finally {
      setLoadingMore(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleteBusy(true);
    try {
      await communityGroupsApi.remove(deleteTarget.slug);
      setPage((prev) =>
        prev
          ? {
              ...prev,
              items: prev.items.filter((g) => g.id !== deleteTarget.id),
              total: Math.max(0, prev.total - 1),
            }
          : prev
      );
      toast.success(isBangla ? 'গ্রুপ মুছে ফেলা হয়েছে।' : 'Group deleted.');
      setDeleteTarget(null);
    } catch (err) {
      toast.error(err?.message || (isBangla ? 'গ্রুপ মুছে ফেলা যায়নি।' : 'Could not delete the group.'));
      setDeleteTarget(null);
    } finally {
      setDeleteBusy(false);
    }
  };

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'কমিউনিটি গ্রুপ — অ্যাডমিন' : 'Community Groups — Admin'}
        </title>
      </Helmet>

      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'কমিউনিটি গ্রুপ' : 'Community Groups'}
          </h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {isBangla
              ? 'সব কমিউনিটি গ্রুপ দেখুন ও খুঁজুন।'
              : 'Browse and search all community groups.'}
            {!canDelete &&
              (isBangla
                ? ' গ্রুপ মুছতে সাইট অ্যাডমিনের অনুমতি লাগবে।'
                : ' Deleting a group requires site admin permission.')}
          </p>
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

        <div className="flex flex-wrap gap-2">
          <select value={privacy} onChange={(e)=>setPrivacy(e.target.value)} aria-label={isBangla?'গোপনীয়তা':'Privacy'} className="h-10 px-3 rounded-full bg-surface border border-line text-sm text-ink">
            <option value="">{isBangla?'সব গোপনীয়তা':'All privacy'}</option>
            <option value="public">{isBangla?'পাবলিক':'Public'}</option>
            <option value="private">{isBangla?'প্রাইভেট':'Private'}</option>
          </select>
          <select value={state} onChange={(e)=>setState(e.target.value)} aria-label={isBangla?'অবস্থা':'State'} className="h-10 px-3 rounded-full bg-surface border border-line text-sm text-ink">
            <option value="all">{isBangla?'সব অবস্থা':'All states'}</option>
            <option value="active">{isBangla?'সক্রিয়':'Active'}</option>
            <option value="removed">{isBangla?'মুছে ফেলা':'Removed'}</option>
          </select>
        </div>

        {page === null ? (
          <LoadingState rows={3} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => load(debouncedQuery, privacy, state)} />
        ) : page.items.length === 0 ? (
          <EmptyListState
            title={
              debouncedQuery.trim()
                ? isBangla
                  ? 'খোঁজার সঙ্গে মিলে এমন গ্রুপ নেই'
                  : 'No groups match your search'
                : isBangla
                  ? 'কোনো কমিউনিটি গ্রুপ নেই'
                  : 'No community groups yet'
            }
          />
        ) : (
          <>
            <p className="text-xs text-ink-muted">
              {isBangla ? `মোট ${page.total}টি গ্রুপ` : `${page.total} groups in total`}
            </p>
            <Card className="divide-y divide-line">
              {page.items.map((group) => (
                <div
                  key={group.id}
                  className="p-4 flex flex-wrap items-center gap-3"
                >
                  {group.coverUrl ? (
                    <img
                      src={group.coverUrl}
                      alt=""
                      className="h-11 w-11 rounded-xl object-cover bg-surface-muted shrink-0"
                    />
                  ) : (
                    <span className="h-11 w-11 rounded-xl bg-gradient-to-br from-primary/80 to-secondary/70 text-white inline-flex items-center justify-center shrink-0">
                      <Users className="h-5 w-5" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <Link
                      to={`/community-groups/${encodeURIComponent(group.slug)}`}
                      className="font-semibold text-ink hover:underline block truncate"
                    >
                      {group.name}
                    </Link>
                    <span className="text-xs text-ink-muted flex flex-wrap items-center gap-x-2">
                      <span>/{group.slug}</span>
                      <span aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <Users className="h-3 w-3" />
                        {group.memberCount} {isBangla ? 'জন সদস্য' : 'members'}
                      </span>
                      {group.owner?.fullName && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{group.owner.fullName}</span>
                        </>
                      )}
                      {group.createdAt && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{formatRelativeDate(group.createdAt, lang)}</span>
                        </>
                      )}
                    </span>
                  </div>
                  {group.deletedAt && (
                    <Badge tone="danger">{isBangla ? 'মুছে ফেলা' : 'Removed'}</Badge>
                  )}
                  <Badge tone={group.privacy === 'private' ? 'warning' : 'success'}>
                    {group.privacy === 'private' ? (
                      <Lock className="h-3 w-3" />
                    ) : (
                      <Globe className="h-3 w-3" />
                    )}
                    {privacyLabel(group.privacy, isBangla)}
                  </Badge>
                  {canDelete && !group.deletedAt && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setDeleteTarget(group)}
                      className={cn('text-danger')}
                    >
                      <Trash2 className="h-4 w-4" />
                      {isBangla ? 'মুছে ফেলুন' : 'Delete'}
                    </Button>
                  )}
                </div>
              ))}
            </Card>
            {page.hasMore && (
              <div className="flex justify-center">
                <Button variant="outline" size="sm" isLoading={loadingMore} onClick={loadMore}>
                  {isBangla ? 'আরও গ্রুপ দেখুন' : 'Load more groups'}
                </Button>
              </div>
            )}
          </>
        )}

        <ConfirmDialog
          open={Boolean(deleteTarget)}
          title={isBangla ? 'গ্রুপটি মুছে ফেলবেন?' : 'Delete this group?'}
          description={
            deleteTarget
              ? isBangla
                ? `“${deleteTarget.name}” গ্রুপ ও এর সব পোস্ট স্থায়ীভাবে মুছে যাবে। এটি ফেরানো যাবে না।`
                : `“${deleteTarget.name}” and all its posts will be permanently deleted.`
              : ''
          }
          confirmLabel={isBangla ? 'মুছে ফেলুন' : 'Delete group'}
          isLoading={deleteBusy}
          onConfirm={handleDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      </div>
    </>
  );
}
