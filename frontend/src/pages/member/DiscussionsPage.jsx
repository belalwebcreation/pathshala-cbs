import { useEffect, useRef } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useSearchParams } from 'react-router-dom';
import { MessagesSquare, PenSquare } from 'lucide-react';
import { Card } from '@/components/common/Card';
import { Button } from '@/components/common/Button';
import { Badge } from '@/components/common/Badge';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/QueryState';
import { PostCardSkeleton } from '@/components/common/Skeleton';
import { useCategoriesQuery } from '@/hooks/useApiQueries';
import { PostCard } from '@/components/posts/PostCard';
import { useFeedStore } from '@/store/useFeedStore';
import { useTranslation } from '@/hooks/useTranslation';
import { DISCUSSION_CATEGORIES } from '@/constants';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';

export function DiscussionsPage() {
  const { isBangla } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  // Own slice: browsing discussions must not clobber the main feed.
  const posts = useFeedStore((s) => s.feedSlices.discussions.posts);
  const isLoading = useFeedStore((s) => s.feedSlices.discussions.isLoading);
  const error = useFeedStore((s) => s.feedSlices.discussions.error);
  const loadMoreError = useFeedStore((s) => s.feedSlices.discussions.loadMoreError);
  const loadedQueryKey = useFeedStore((s) => s.feedSlices.discussions.loadedQueryKey);
  const loadFeed = useFeedStore((s) => s.loadFeed);
  const loadMoreFeed = useFeedStore((s) => s.loadMoreFeed);
  const feedHasMore = useFeedStore((s) => s.feedSlices.discussions.hasMore);
  const isLoadingMore = useFeedStore((s) => s.feedSlices.discussions.isLoadingMore);
  const sentinelRef = useRef(null);
  const { data: apiCategories } = useCategoriesQuery();
  const categories = apiCategories?.length ? apiCategories : DISCUSSION_CATEGORIES;

  const selectedSlug = searchParams.get('category') || 'all';
  const params = selectedSlug === 'all' ? { feed: 'all' } : { category: selectedSlug };
  const currentQueryKey = JSON.stringify(params);

  useEffect(() => {
    loadFeed(params, { slice: 'discussions' }).catch(() => {});
    // params identity changes every render; the slug is the query.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSlug, loadFeed]);

  // Same cursor infinite scroll as the feed.
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting) && !loadMoreError) {
          loadMoreFeed('discussions').catch(() => {});
        }
      },
      { rootMargin: '600px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [loadMoreFeed, feedHasMore, posts.length, isLoading, isLoadingMore, loadMoreError]);

  const filteredPosts =
    selectedSlug === 'all'
      ? posts
      : posts.filter((p) => p.category === selectedSlug);

  const activeCategory = categories.find((c) => c.slug === selectedSlug);

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'সাহিত্য আলোচনা — পাঠশালা CBS' : 'Discussions — Pathshala CBS'}
        </title>
      </Helmet>

      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-ink">
              {activeCategory
                ? isBangla
                  ? activeCategory.nameBn
                  : activeCategory.nameEn
                : isBangla
                  ? 'সাহিত্য ও জ্ঞানচর্চার আলোচনা'
                  : 'Structured Discussions'}
            </h1>
            <p className="text-sm text-ink-muted mt-0.5">
              {isBangla
                ? 'বিষয়ভিত্তিক ক্যাটাগরি নির্বাচন করে আলোচনায় অংশ নিন।'
                : 'Browse literary discussions organized by topic.'}
            </p>
          </div>
          <Link to={ROUTES.CREATE_POST}>
            <Button variant="primary" size="sm">
              <PenSquare className="h-4 w-4" />
              <span>{isBangla ? 'আলোচনা শুরু করুন' : 'Start Discussion'}</span>
            </Button>
          </Link>
        </div>

        {/* Category grid selector */}
        <Card className="p-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSearchParams({})}
            className={cn(
              'px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-medium border transition-colors cursor-pointer',
              selectedSlug === 'all'
                ? 'bg-primary text-white border-primary'
                : 'bg-surface text-ink-muted border-line hover:text-ink'
            )}
          >
            {isBangla ? 'সব ক্যাটাগরি' : 'All Categories'}
          </button>

          {categories.map((cat) => {
            const active = selectedSlug === cat.slug;
            return (
              <button
                key={cat.slug}
                type="button"
                onClick={() => setSearchParams({ category: cat.slug })}
                className={cn(
                  'px-3.5 py-1.5 rounded-xl text-xs sm:text-sm font-medium border inline-flex items-center gap-1.5 transition-colors cursor-pointer',
                  active
                    ? 'bg-secondary text-white border-secondary'
                    : 'bg-surface text-ink-muted border-line hover:text-ink'
                )}
              >
                <span>{isBangla ? cat.nameBn : cat.nameEn}</span>
              </button>
            );
          })}
        </Card>

        {isLoading && (posts.length === 0 || loadedQueryKey !== currentQueryKey) ? (
          <div className="space-y-4" aria-busy="true">
            <PostCardSkeleton />
            <PostCardSkeleton />
          </div>
        ) : error && (posts.length === 0 || loadedQueryKey !== currentQueryKey) ? (
          <ErrorState
            error={error}
            onRetry={() => loadFeed(params, { slice: 'discussions' }).catch(() => {})}
          />
        ) : filteredPosts.length === 0 && !isLoading ? (
          <EmptyState
            icon={MessagesSquare}
            title={
              isBangla
                ? 'এই ক্যাটাগরিতে এখনো কোনো আলোচনা নেই'
                : 'No discussions in this category yet'
            }
            description={
              isBangla
                ? 'প্রথম প্রশ্ন বা বিশ্লেষণ লিখে আলোচনাটি শুরু করুন।'
                : 'Be the first to spark a thoughtful thread here.'
            }
            action={
              <Link to={ROUTES.CREATE_POST}>
                <Button variant="primary" size="sm">
                  {isBangla ? 'নতুন আলোচনা লিখুন' : 'Create Post'}
                </Button>
              </Link>
            }
          />
        ) : (
          <div className="space-y-4">
            {filteredPosts.map((post) => (
              <PostCard key={post.id} post={post} />
            ))}
            <div ref={sentinelRef} aria-hidden="true" className="h-1" />
            {isLoadingMore && <PostCardSkeleton />}
            {loadMoreError && !isLoadingMore && (
              <div className="flex justify-center pt-1">
                <Button variant="outline" size="sm" onClick={() => loadMoreFeed('discussions').catch(() => {})}>
                  {isBangla ? 'আরও আলোচনা লোড করা যায়নি — আবার চেষ্টা করুন' : 'Could not load more — retry'}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
