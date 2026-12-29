import { AlertTriangle, RefreshCw } from 'lucide-react';
import { EmptyState } from '@/components/common/EmptyState';
import { Skeleton } from '@/components/common/Skeleton';
import { Button } from '@/components/common/Button';
import { useTranslation } from '@/hooks/useTranslation';

/** Honest loading / error / empty states for API-backed pages. */
export function LoadingState({ rows = 3 }) {
  return (
    <div className="space-y-4" role="status" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className="h-32 w-full" />
      ))}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  const { isBangla } = useTranslation();
  const offline = !error?.status;
  return (
    <EmptyState
      icon={AlertTriangle}
      title={
        offline
          ? isBangla
            ? 'সার্ভারের সাথে সংযোগ করা যায়নি'
            : 'Could not reach the server'
          : isBangla
            ? 'তথ্য লোড করা যায়নি'
            : 'Could not load data'
      }
      description={
        error?.message ||
        (isBangla
          ? 'ব্যাকএন্ড চালু আছে কিনা যাচাই করে আবার চেষ্টা করুন।'
          : 'Check that the backend is running, then try again.')
      }
      action={
        onRetry ? (
          <Button variant="outline" size="sm" onClick={onRetry}>
            <RefreshCw className="h-4 w-4" />
            {isBangla ? 'আবার চেষ্টা করুন' : 'Retry'}
          </Button>
        ) : null
      }
    />
  );
}

export function EmptyListState({ title, description, action }) {
  const { isBangla } = useTranslation();
  return (
    <EmptyState
      title={title || (isBangla ? 'এখনো কিছু নেই' : 'Nothing here yet')}
      description={
        description ||
        (isBangla
          ? 'সার্ভারে এখনো কোনো তথ্য নেই। প্রথমটি যোগ করুন!'
          : 'There is no data on the server yet.')
      }
      action={action}
    />
  );
}
