import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { PostCard } from '@/components/posts/PostCard';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState, LoadingState } from '@/components/common/QueryState';
import { Button } from '@/components/common/Button';
import { selectPostById, useFeedStore } from '@/store/useFeedStore';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';

export function PostDetailPage() {
  const { id } = useParams();
  const { isBangla } = useTranslation();
  const post = useFeedStore((s) => selectPostById(s, id));
  const loadPost = useFeedStore((s) => s.loadPost);
  const loadComments = useFeedStore((s) => s.loadComments);
  const [isLoading, setIsLoading] = useState(!post);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    loadPost(id)
      .then(() => loadComments(id).catch(() => {}))
      .catch((err) => {
        if (!cancelled) setError(err);
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, loadPost, loadComments]);

  if (isLoading && !post) return <LoadingState rows={2} />;
  if (error && !post && error.status !== 404) {
    return <ErrorState error={error} onRetry={() => window.location.reload()} />;
  }
  if (!post) {
    return (
      <EmptyState
        title={isBangla ? 'পোস্টটি খুঁজে পাওয়া যায়নি' : 'Post not found'}
        description={
          isBangla
            ? 'এই পোস্টটি হয়তো মুছে ফেলা হয়েছে অথবা ঠিকানাটি সঠিক নয়।'
            : 'This post may have been removed or the link is invalid.'
        }
        action={
          <Link to={ROUTES.FEED}>
            <Button variant="primary" size="sm">
              <ArrowLeft className="h-4 w-4" />
              {isBangla ? 'ফিডে ফিরে যান' : 'Back to Feed'}
            </Button>
          </Link>
        }
      />
    );
  }

  return (
    <>
      <Helmet>
        <title>
          {post.author.fullName} — {isBangla ? 'পাঠশালা CBS' : 'Pathshala CBS'}
        </title>
      </Helmet>

      <div className="space-y-4">
        <Link
          to={ROUTES.FEED}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-ink transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{isBangla ? 'ফিডে ফিরে যান' : 'Back to Feed'}</span>
        </Link>

        <PostCard post={post} defaultCommentsOpen realtime />
      </div>
    </>
  );
}
