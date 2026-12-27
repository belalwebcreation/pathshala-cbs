import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { useAdminStore } from '@/store/useAdminStore';
import { useTranslation } from '@/hooks/useTranslation';
import { formatRelativeDate } from '@/utils/cn';

export function AdminCommentsPage() {
  const { isBangla, lang } = useTranslation();
  const comments = useAdminStore((s) => s.comments);
  const deleteComment = useAdminStore((s) => s.deleteAdminComment);
  const restoreComment = useAdminStore((s) => s.restoreAdminComment);
  const loadComments = useAdminStore((s) => s.loadComments);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadComments()
      .catch((err) => setError(err))
      .finally(() => setIsLoading(false));
  }, [loadComments]);

  const handleRemove = async (comment) => {
    try {
      await deleteComment(comment.id);
      toast.success(isBangla ? 'মন্তব্য অপসারণ করা হয়েছে।' : 'Comment removed.');
    } catch (err) {
      toast.error(err?.message || 'Failed.');
    }
  };

  const handleRestore = async (comment) => {
    try {
      await restoreComment(comment.id);
      toast.success(isBangla ? 'মন্তব্য পুনরুদ্ধার করা হয়েছে।' : 'Comment restored.');
    } catch (err) {
      toast.error(err?.message || 'Failed.');
    }
  };

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'মন্তব্য ব্যবস্থাপনা — অ্যাডমিন' : 'Comments — Admin'}</title>
      </Helmet>

      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'মন্তব্য ব্যবস্থাপনা' : 'Comments Moderation'}
          </h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {isBangla
              ? 'রিপোর্টকৃত ও সাম্প্রতিক মন্তব্য পর্যালোচনা করুন।'
              : 'Review flagged and recent comments across the community.'}
          </p>
        </div>

        {isLoading && comments.length === 0 ? (
          <LoadingState rows={3} />
        ) : error && comments.length === 0 ? (
          <ErrorState
            error={error}
            onRetry={() => {
              setError(null);
              setIsLoading(true);
              loadComments().catch((err) => setError(err)).finally(() => setIsLoading(false));
            }}
          />
        ) : comments.length === 0 ? (
          <EmptyListState title={isBangla ? 'কোনো মন্তব্য নেই' : 'No comments yet'} />
        ) : (
        <div className="space-y-3">
          {comments.map((c) => (
            <Card key={c.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <strong className="text-sm text-ink">{c.authorName}</strong>
                  <span className="text-ink-muted">• {c.postTitle}</span>
                  <span className="text-ink-muted">• {formatRelativeDate(c.createdAt, lang)}</span>
                  {c.removed && <Badge tone="danger">{isBangla ? 'অপসারিত' : 'Removed'}</Badge>}
                </div>
                <p className="text-sm text-ink">
                  {c.removed
                    ? isBangla
                      ? '(অপসারিত মন্তব্য)'
                      : '(removed comment)'
                    : c.content}
                </p>
              </div>
              {c.removed ? (
                <Button size="sm" variant="outline" onClick={() => handleRestore(c)}>
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>{isBangla ? 'পুনরুদ্ধার' : 'Restore'}</span>
                </Button>
              ) : (
                <Button size="sm" variant="danger" onClick={() => handleRemove(c)}>
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{isBangla ? 'অপসারণ' : 'Remove'}</span>
                </Button>
              )}
            </Card>
          ))}
        </div>
        )}
      </div>
    </>
  );
}
