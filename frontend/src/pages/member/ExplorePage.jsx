import { useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useSearchParams } from 'react-router-dom';
import { BookOpen, Clock, Compass, Search, Users, X } from 'lucide-react';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Avatar } from '@/components/common/Avatar';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState, LoadingState } from '@/components/common/QueryState';
import { useCategoriesQuery, useSearchQuery } from '@/hooks/useApiQueries';
import { useFeedStore } from '@/store/useFeedStore';
import { useMemberStore } from '@/store/useMemberStore';
import { useTranslation } from '@/hooks/useTranslation';
import { useAuthStore } from '@/store/useAuthStore';
import { ADMIN_ROLES } from '@/constants';
import { useDebounce } from '@/hooks/useDebounce';
import { DISCUSSION_CATEGORIES } from '@/constants';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';

const SEARCH_TABS = [
  { key: 'all', bn: 'সব', en: 'All' },
  { key: 'posts', bn: 'পোস্ট', en: 'Posts' },
  { key: 'members', bn: 'সদস্য', en: 'Members' },
  { key: 'reviews', bn: 'বই রিভিউ', en: 'Reviews' },
  { key: 'categories', bn: 'ক্যাটাগরি', en: 'Categories' },
];

export function ExplorePage() {
  const { isBangla } = useTranslation();
  const posts = useFeedStore((s) => s.feedSlices.explore.posts);
  const members = useMemberStore((s) => s.members);
  const bookReviews = useMemberStore((s) => s.bookReviews);
  const recentSearches = useMemberStore((s) => s.recentSearches);
  const addSearchHistory = useMemberStore((s) => s.addSearchHistory);
  const removeSearchHistory = useMemberStore((s) => s.removeSearchHistory);

  const loadFeed = useFeedStore((s) => s.loadFeed);
  const loadMembers = useMemberStore((s) => s.loadMembers);
  const currentRole = useAuthStore((s) => s.user?.role);
  const loadReviews = useMemberStore((s) => s.loadReviews);
  const { data: apiCategories } = useCategoriesQuery();
  const categories = apiCategories?.length ? apiCategories : DISCUSSION_CATEGORIES;

  const [searchParams, setSearchParams] = useSearchParams();
  // Header search lands here as /explore?q=... — seed and follow it.
  const [query, setQuery] = useState(() => searchParams.get('q') || '');
  const [scope, setScope] = useState('all');

  useEffect(() => {
    const urlQuery = searchParams.get('q') || '';
    setQuery((prev) => (prev === urlQuery ? prev : urlQuery));
  }, [searchParams]);
  const debouncedQuery = useDebounce(query, 350);
  const q = debouncedQuery.trim();
  const search = useSearchQuery(q);

  useEffect(() => {
    loadFeed({}, { slice: 'explore' }).catch(() => {});
    if (ADMIN_ROLES.includes(currentRole)) loadMembers().catch(() => {});
    loadReviews().catch(() => {});
  }, [loadFeed, loadMembers, loadReviews, currentRole]);

  const results = useMemo(() => {
    if (q && search.data) {
      return {
        matchedPosts: search.data.posts,
        matchedMembers: search.data.members,
        matchedReviews: search.data.reviews,
        matchedCategories: search.data.categories,
      };
    }
    return {
      matchedPosts: posts.slice(0, 3),
      matchedMembers: members.slice(0, 3),
      matchedReviews: bookReviews.slice(0, 2),
      matchedCategories: categories,
    };
  }, [q, search.data, posts, members, bookReviews, categories]);

  const handleSubmit = (e) => {
    e.preventDefault();
    if (query.trim()) {
      addSearchHistory(query);
      setSearchParams({ q: query.trim() }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  };

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'অন্বেষণ ও সার্চ — পাঠশালা CBS' : 'Explore & Search — Pathshala CBS'}</title>
      </Helmet>

      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'অন্বেষণ ও গ্লোবাল সার্চ' : 'Explore & Global Search'}
          </h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {isBangla
              ? 'পোস্ট, সদস্য, বই রিভিউ এবং আলোচনার ক্যাটাগরি একসাথে খুঁজুন।'
              : 'Search across public posts, members, book reviews, and discussion categories.'}
          </p>
        </div>

        {/* Search input */}
        <Card className="p-4 space-y-3">
          <form onSubmit={handleSubmit} className="relative">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={
                isBangla
                  ? 'বই, লেখক, সদস্য বা আলোচনার বিষয় লিখুন...'
                  : 'Search books, authors, members, or topics...'
              }
              className="w-full h-11 pl-10 pr-4 rounded-xl border border-line bg-bg text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-secondary/30"
            />
          </form>

          {recentSearches.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1 text-ink-muted">
                <Clock className="h-3.5 w-3.5" />
                {isBangla ? 'সাম্প্রতিক:' : 'Recent:'}
              </span>
              {recentSearches.map((item) => (
                <span
                  key={item}
                  className="inline-flex items-center gap-1 rounded-full bg-surface-muted border border-line px-2.5 py-1 text-ink"
                >
                  <button
                    type="button"
                    onClick={() => setQuery(item)}
                    className="hover:text-secondary cursor-pointer"
                  >
                    {item}
                  </button>
                  <button
                    type="button"
                    onClick={() => removeSearchHistory(item)}
                    aria-label={`Remove ${item}`}
                    className="text-ink-muted hover:text-danger cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </span>
              ))}
            </div>
          )}
        </Card>

        {/* Scope tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {SEARCH_TABS.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setScope(tab.key)}
              className={cn(
                'px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium border whitespace-nowrap transition-colors cursor-pointer',
                scope === tab.key
                  ? 'bg-primary text-white border-primary'
                  : 'bg-surface text-ink-muted border-line hover:text-ink'
              )}
            >
              {isBangla ? tab.bn : tab.en}
            </button>
          ))}
        </div>

        {/* Categories */}
        {(scope === 'all' || scope === 'categories') && results.matchedCategories.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="text-sm font-semibold text-ink">
              {isBangla ? 'আলোচনার ক্যাটাগরি' : 'Discussion Categories'}
            </h2>
            <div className="flex flex-wrap gap-2">
              {results.matchedCategories.map((cat) => (
                <Link
                  key={cat.slug}
                  to={`${ROUTES.DISCUSSIONS}?category=${cat.slug}`}
                  className="px-3.5 py-2 rounded-xl border border-line bg-surface text-sm font-medium text-ink hover:border-secondary hover:text-secondary transition-colors"
                >
                  {isBangla ? cat.nameBn : cat.nameEn}
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Members */}
        {(scope === 'all' || scope === 'members') && results.matchedMembers.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="text-sm font-semibold text-ink inline-flex items-center gap-1.5">
              <Users className="h-4 w-4 text-secondary" />
              {isBangla ? 'সদস্যবৃন্দ' : 'Members'}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {results.matchedMembers.map((m) => (
                <Link key={m.id} to={`/members/${m.username}`}>
                  <Card className="p-4 flex items-center gap-3 hover:border-secondary/40 transition-colors">
                    <Avatar name={m.fullName} src={m.avatarUrl} size="md" />
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-ink truncate">{m.fullName}</p>
                      <p className="text-xs text-ink-muted truncate">@{m.username}</p>
                    </div>
                  </Card>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Book Reviews */}
        {(scope === 'all' || scope === 'reviews') && results.matchedReviews.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="text-sm font-semibold text-ink inline-flex items-center gap-1.5">
              <BookOpen className="h-4 w-4 text-accent-hover" />
              {isBangla ? 'বই পর্যালোচনা' : 'Book Reviews'}
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {results.matchedReviews.map((rev) => (
                <Link key={rev.id} to={ROUTES.BOOK_REVIEWS}>
                  <Card className="p-4 space-y-1.5 hover:border-secondary/40 transition-colors">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-ink truncate">{rev.bookTitle}</h3>
                      <Badge tone="accent">★ {rev.rating}/5</Badge>
                    </div>
                    <p className="text-xs text-ink-muted">{rev.author}</p>
                    <p className="text-xs text-ink line-clamp-2">{rev.review}</p>
                  </Card>
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Posts */}
        {(scope === 'all' || scope === 'posts') && results.matchedPosts.length > 0 && (
          <section className="space-y-2.5">
            <h2 className="text-sm font-semibold text-ink inline-flex items-center gap-1.5">
              <Compass className="h-4 w-4 text-primary dark:text-accent" />
              {isBangla ? 'পোস্ট ও আলোচনা' : 'Posts & Discussions'}
            </h2>
            <div className="space-y-3">
              {results.matchedPosts.map((post) => (
                <Link key={post.id} to={`/posts/${post.id}`} className="block">
                  <Card className="p-4 space-y-1.5 hover:border-secondary/40 transition-colors">
                    <p className="text-xs font-semibold text-secondary">{post.author.fullName}</p>
                    <p className="text-sm text-ink line-clamp-2">{post.content}</p>
                  </Card>
                </Link>
              ))}
            </div>
          </section>
        )}

        {q && search.isLoading && <LoadingState rows={2} />}
        {q && search.isError && (
          <ErrorState error={search.error} onRetry={() => search.refetch()} />
        )}
        {q &&
          !search.isLoading &&
          !search.isError &&
          results.matchedPosts.length === 0 &&
          results.matchedMembers.length === 0 &&
          results.matchedReviews.length === 0 &&
          results.matchedCategories.length === 0 && (
            <EmptyState
              icon={Search}
              title={isBangla ? 'কোনো ফলাফল পাওয়া যায়নি' : 'No results found'}
              description={
                isBangla
                  ? 'অন্য কোনো শব্দ দিয়ে খুঁজে দেখুন।'
                  : 'Try searching with different keywords.'
              }
            />
          )}
      </div>
    </>
  );
}
