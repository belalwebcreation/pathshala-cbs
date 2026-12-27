import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Pin, RotateCcw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { useAdminStore } from '@/store/useAdminStore';
import { useTranslation } from '@/hooks/useTranslation';
import { getReactionTotal, POST_TYPE_LABELS } from '@/utils/reactions';
import { formatRelativeDate } from '@/utils/cn';

export function AdminPostsPage() {
  const { isBangla, lang } = useTranslation();
  const posts = useAdminStore((s) => s.posts);
  const loadPosts = useAdminStore((s) => s.loadPosts);
  const moderatePost = useAdminStore((s) => s.moderatePost);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadPosts()
      .catch((err) => setError(err))
      .finally(() => setIsLoading(false));
  }, [loadPosts]);

  const handleModerate = async (post, action, bn, en) => {
    try {
      await moderatePost(post.id, action);
      toast.success(isBangla ? bn : en);
    } catch (err) {
      toast.error(err?.message || 'Failed.');
    }
  };

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'পোস্ট ব্যবস্থাপনা — অ্যাডমিন' : 'Posts — Admin'}</title>
      </Helmet>

      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'পোস্ট ও কন্টেন্ট ব্যবস্থাপনা' : 'Content Management'}
          </h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {isBangla
              ? 'গুরুত্বপূর্ণ পোস্ট পিন করুন বা নীতিমালা ভঙ্গকারী পোস্ট অপসারণ করুন।'
              : 'Review, pin, or remove community posts.'}
          </p>
        </div>

        {isLoading && posts.length === 0 ? (
          <LoadingState rows={4} />
        ) : error && posts.length === 0 ? (
          <ErrorState
            error={error}
            onRetry={() => {
              setError(null);
              setIsLoading(true);
              loadPosts().catch((err) => setError(err)).finally(() => setIsLoading(false));
            }}
          />
        ) : posts.length === 0 ? (
          <EmptyListState title={isBangla ? 'কোনো পোস্ট নেই' : 'No posts yet'} />
        ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-surface-muted/70 text-xs font-semibold text-ink-muted uppercase">
                <tr>
                  <th className="px-4 py-3">{isBangla ? 'লেখক ও সারসংক্ষেপ' : 'Author & Content'}</th>
                  <th className="px-4 py-3">{isBangla ? 'ধরন' : 'Type'}</th>
                  <th className="px-4 py-3">{isBangla ? 'রিঅ্যাকশন' : 'Reactions'}</th>
                  <th className="px-4 py-3">{isBangla ? 'তারিখ' : 'Date'}</th>
                  <th className="px-4 py-3 text-right">{isBangla ? 'অ্যাকশন' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {posts.map((post) => {
                  const typeMeta = POST_TYPE_LABELS[post.postType] || POST_TYPE_LABELS.general;
                  return (
                    <tr key={post.id} className="hover:bg-bg/60">
                      <td className="px-4 py-3 max-w-md">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-ink">{post.author.fullName}</span>
                          {post.isPinned && <Badge tone="accent">Pinned</Badge>}
                          {post.deletedAt && (
                            <Badge tone="danger">{isBangla ? 'অপসারিত' : 'Removed'}</Badge>
                          )}
                        </div>
                        <p className="text-xs text-ink-muted line-clamp-2 mt-0.5">{post.content}</p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={typeMeta.tone}>{isBangla ? typeMeta.bn : typeMeta.en}</Badge>
                      </td>
                      <td className="px-4 py-3 text-xs font-medium text-ink">
                        {getReactionTotal(post.reactions)}
                      </td>
                      <td className="px-4 py-3 text-xs text-ink-muted whitespace-nowrap">
                        {formatRelativeDate(post.createdAt, lang)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <Button
                            size="sm"
                            variant={post.isPinned ? 'accent' : 'outline'}
                            onClick={() =>
                              handleModerate(
                                post,
                                post.isPinned ? 'unpin' : 'pin',
                                post.isPinned ? 'আনপিন করা হয়েছে।' : 'পিন করা হয়েছে।',
                                post.isPinned ? 'Unpinned.' : 'Pinned.'
                              )
                            }
                          >
                            <Pin className="h-3.5 w-3.5" />
                            <span>{post.isPinned ? (isBangla ? 'আনপিন' : 'Unpin') : (isBangla ? 'পিন' : 'Pin')}</span>
                          </Button>
                          {post.deletedAt ? (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                handleModerate(post, 'restore', 'পোস্ট পুনরুদ্ধার করা হয়েছে।', 'Post restored.')
                              }
                            >
                              <RotateCcw className="h-3.5 w-3.5" />
                              <span>{isBangla ? 'পুনরুদ্ধার' : 'Restore'}</span>
                            </Button>
                          ) : (
                            <Button
                              size="icon"
                              variant="ghost"
                              aria-label="Remove post"
                              onClick={() =>
                                handleModerate(post, 'remove', 'পোস্ট অপসারণ করা হয়েছে।', 'Post removed.')
                              }
                            >
                              <Trash2 className="h-4 w-4 text-danger" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
        )}
      </div>
    </>
  );
}
