import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { Bookmark } from 'lucide-react';
import { PostCard } from '@/components/posts/PostCard';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState, LoadingState } from '@/components/common/QueryState';
import { Button } from '@/components/common/Button';
import { useFeedStore } from '@/store/useFeedStore';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';

export function SavedPostsPage() {
  const { isBangla } = useTranslation();
  const savedPostsAll = useFeedStore((s) => s.savedPosts);
  const bookmarkedIds = useFeedStore((s) => s.bookmarkedIds);
  const loadSaved = useFeedStore((s) => s.loadSaved);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadSaved()
      .catch(setError)
      .finally(() => setIsLoading(false));
  }, [loadSaved]);

  const savedPosts = savedPostsAll.filter((post) => bookmarkedIds.includes(post.id));

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'সংরক্ষিত পোস্ট — পাঠশালা CBS' : 'Saved Posts — Pathshala CBS'}
        </title>
      </Helmet>

      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'সংরক্ষিত পোস্টসমূহ' : 'Saved Posts'}
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            {isBangla
              ? 'পরে পড়ার জন্য আপনি যে পোস্ট ও রিভিউগুলো বুকমার্ক করেছেন।'
              : 'Posts and book reviews you bookmarked to revisit later.'}
          </p>
        </div>

        {isLoading ? (
          <LoadingState rows={2} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => loadSaved({ force: true }).catch(setError)} />
        ) : savedPosts.length === 0 ? (
          <EmptyState
            icon={Bookmark}
            title={isBangla ? 'এখনো কোনো পোস্ট সংরক্ষণ করা হয়নি' : 'No saved posts yet'}
            description={
              isBangla
                ? 'ফিডের যেকোনো পোস্টে “সংরক্ষণ” বাটনে ক্লিক করে এখানে যুক্ত করতে পারবেন।'
                : 'Tap Save on any post in the feed to bookmark it here.'
            }
            action={
              <Link to={ROUTES.FEED}>
                <Button variant="primary" size="sm">
                  {isBangla ? 'ফিড দেখুন' : 'Browse Feed'}
                </Button>
              </Link>
            }
          />
        ) : (
          <div className="space-y-4">
            {savedPosts.map((post) => (
              <PostCard key={post.id} post={post} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
