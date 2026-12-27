import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { ShieldAlert } from 'lucide-react';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { useAdminStore } from '@/store/useAdminStore';
import { useTranslation } from '@/hooks/useTranslation';
import { formatRelativeDate } from '@/utils/cn';

export function AdminModerationPage() {
  const { isBangla, lang } = useTranslation();
  const history = useAdminStore((s) => s.moderationHistory);
  const loadModerationHistory = useAdminStore((s) => s.loadModerationHistory);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadModerationHistory()
      .catch((err) => setError(err))
      .finally(() => setIsLoading(false));
  }, [loadModerationHistory]);

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'মডারেশন সেন্টার — অ্যাডমিন' : 'Moderation — Admin'}</title>
      </Helmet>

      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'মডারেশন সেন্টার' : 'Moderation Center'}
          </h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {isBangla
              ? 'সদস্য, পোস্ট ও মন্তব্যের উপর নেওয়া সব মডারেশন ব্যবস্থার ইতিহাস।'
              : 'History of moderation actions taken on members, posts, and comments.'}
          </p>
        </div>

        <Card className="p-5 flex items-start gap-3 text-xs text-ink-muted leading-relaxed bg-secondary/5 border-secondary/25">
          <ShieldAlert className="h-5 w-5 text-secondary shrink-0" />
          <p>
            {isBangla
              ? 'নতুন ব্যবস্থা সদস্য, পোস্ট ও মন্তব্য ব্যবস্থাপনা পেজ থেকে নিন — প্রতিটি ব্যবস্থা স্বয়ংক্রিয়ভাবে এখানে নথিভুক্ত হয়। আলাদা করে ম্যানুয়াল অ্যাকশন যোগ করার কোনো API নেই।'
              : 'Take new actions from the Members, Posts, and Comments pages — each one is recorded here automatically. There is no API for logging a manual action separately.'}
          </p>
        </Card>

        {isLoading && history.length === 0 ? (
          <LoadingState rows={3} />
        ) : error && history.length === 0 ? (
          <ErrorState
            error={error}
            onRetry={() => {
              setError(null);
              setIsLoading(true);
              loadModerationHistory()
                .catch((err) => setError(err))
                .finally(() => setIsLoading(false));
            }}
          />
        ) : history.length === 0 ? (
          <EmptyListState
            title={isBangla ? 'এখনো কোনো মডারেশন ব্যবস্থা নেই' : 'No moderation actions yet'}
          />
        ) : (
          <Card className="divide-y divide-line">
            {history.map((item) => (
              <div key={item.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      tone={
                        /ban|suspend|remove/.test(item.action || '') ? 'danger' : 'warning'
                      }
                    >
                      {item.action}
                    </Badge>
                    <strong className="text-sm text-ink">{item.target}</strong>
                  </div>
                  {item.reason && <p className="text-sm text-ink-muted">{item.reason}</p>}
                </div>
                <div className="text-xs text-ink-muted text-right">
                  <p>@{item.actor}</p>
                  <p>{formatRelativeDate(item.createdAt, lang)}</p>
                </div>
              </div>
            ))}
          </Card>
        )}
      </div>
    </>
  );
}
