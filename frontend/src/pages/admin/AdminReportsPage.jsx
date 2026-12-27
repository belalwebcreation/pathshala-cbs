import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { useAdminStore } from '@/store/useAdminStore';
import { useTranslation } from '@/hooks/useTranslation';
import { formatRelativeDate } from '@/utils/cn';

const STATUS_TONE = {
  open: 'danger',
  reviewing: 'warning',
  resolved: 'success',
  dismissed: 'neutral',
};

export function AdminReportsPage() {
  const { isBangla, lang } = useTranslation();
  const reports = useAdminStore((s) => s.reports);
  const updateReport = useAdminStore((s) => s.updateReport);
  const loadReports = useAdminStore((s) => s.loadReports);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadReports()
      .catch((err) => setError(err))
      .finally(() => setIsLoading(false));
  }, [loadReports]);

  const handleReview = async (report, status) => {
    try {
      await updateReport(report.id, {
        status,
        moderatorNote:
          report.moderatorNote ||
          (status === 'resolved'
            ? 'পর্যালোচনা শেষে সমাধান করা হয়েছে।'
            : 'পর্যালোচনা শেষে বাতিল করা হয়েছে।'),
      });
      toast.success(
        status === 'resolved'
          ? isBangla
            ? 'রিপোর্ট সমাধান করা হয়েছে।'
            : 'Report resolved.'
          : isBangla
            ? 'রিপোর্ট বাতিল করা হয়েছে।'
            : 'Report dismissed.'
      );
    } catch (err) {
      toast.error(err?.message || 'Failed.');
    }
  };

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'রিপোর্টসমূহ — অ্যাডমিন' : 'Reports — Admin'}</title>
      </Helmet>

      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'রিপোর্টকৃত কন্টেন্ট ও সদস্য' : 'Reported Content & Members'}
          </h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {isBangla
              ? 'রিপোর্টের কারণ পর্যালোচনা করুন, নোট যোগ করুন এবং সমাধান করুন।'
              : 'Review reported posts, comments, and members with moderator notes.'}
          </p>
        </div>

        {isLoading && reports.length === 0 ? (
          <LoadingState rows={3} />
        ) : error && reports.length === 0 ? (
          <ErrorState
            error={error}
            onRetry={() => {
              setError(null);
              setIsLoading(true);
              loadReports().catch((err) => setError(err)).finally(() => setIsLoading(false));
            }}
          />
        ) : reports.length === 0 ? (
          <EmptyListState title={isBangla ? 'কোনো রিপোর্ট নেই' : 'No reports yet'} />
        ) : (
        <div className="space-y-4">
          {reports.map((rep) => (
            <Card key={rep.id} className="p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="primary">{rep.targetType}</Badge>
                    <Badge tone={STATUS_TONE[rep.status] || 'neutral'}>{rep.status}</Badge>
                    <span className="text-xs text-ink-muted">
                      {formatRelativeDate(rep.createdAt, lang)}
                    </span>
                  </div>
                  <h2 className="text-base font-bold text-ink">{rep.reason}</h2>
                  <p className="text-sm text-ink-muted">{rep.targetSummary}</p>
                  <p className="text-xs text-ink-muted">
                    {isBangla ? 'রিপোর্ট করেছেন: ' : 'Reported by: '}@{rep.reportedBy}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(rep.status === 'open' || rep.status === 'reviewing') && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => handleReview(rep, 'dismissed')}
                      >
                        {isBangla ? 'বাতিল করুন' : 'Dismiss'}
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => handleReview(rep, 'resolved')}
                      >
                        {isBangla ? 'সমাধান করুন' : 'Resolve'}
                      </Button>
                    </>
                  )}
                </div>
              </div>

              {rep.moderatorNote && (
                <div className="rounded-xl bg-bg border border-line px-3.5 py-2.5 text-xs text-ink">
                  <strong className="font-semibold">
                    {isBangla ? 'মডারেটর নোট: ' : 'Moderator note: '}
                  </strong>
                  {rep.moderatorNote}
                </div>
              )}
            </Card>
          ))}
        </div>
        )}
      </div>
    </>
  );
}
