import { useEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useSearchParams } from 'react-router-dom';
import { MessagesSquare, PenSquare } from 'lucide-react';
import { Card } from '@/components/common/Card';
import { Button } from '@/components/common/Button';
import { Badge } from '@/components/common/Badge';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState, LoadingState } from '@/components/common/QueryState';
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
  const posts = useFeedStore((s) => s.posts);
  const isLoading = useFeedStore((s) => s.isLoading);
  const error = useFeedStore((s) => s.error);
  const loadFeed = useFeedStore((s) => s.loadFeed);
  const { data: apiCategories } = useCategoriesQuery();
  const categories = apiCategories?.length ? apiCategories : DISCUSSION_CATEGORIES;

  const selectedSlug = searchParams.get('category') || 'all';

  useEffect(() => {
    loadFeed(selectedSlug === 'all' ? {} : { category: selectedSlug }).catch(() => {});
  }, [selectedSlug, loadFeed]);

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
            const count = posts.filter((p) => p.category === cat.slug).length;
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
                {count > 0 && (
                  <Badge
                    tone={active ? 'accent' : 'neutral'}
                    className="px-1.5 py-0 text-[10px]"
                  >
                    {count}
                  </Badge>
                )}
              </button>
            );
          })}
        </Card>

        {isLoading && posts.length === 0 ? (
          <LoadingState />
        ) : error && posts.length === 0 ? (
          <ErrorState error={error} onRetry={() => loadFeed().catch(() => {})} />
        ) : filteredPosts.length === 0 ? (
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
          </div>
        )}
      </div>
    </>
  );
}
