import { cn } from '@/utils/cn';

export function Skeleton({ className }) {
  return (
    <div
      aria-hidden="true"
      className={cn('animate-pulse rounded-xl bg-surface-muted', className)}
    />
  );
}

/** Feed-shaped placeholder matching PostCard layout (header, text, media, actions). */
export function PostCardSkeleton() {
  return (
    <div
      className="card-surface p-4 sm:p-5 space-y-4"
      role="status"
      aria-label="Loading post"
    >
      <div className="flex items-center gap-3">
        <Skeleton className="h-10 w-10 !rounded-full shrink-0" />
        <div className="space-y-2 flex-1">
          <Skeleton className="h-3.5 w-36 max-w-full" />
          <Skeleton className="h-3 w-24 max-w-full" />
        </div>
      </div>
      <div className="space-y-2">
        <Skeleton className="h-3.5 w-full" />
        <Skeleton className="h-3.5 w-11/12" />
        <Skeleton className="h-3.5 w-2/3" />
      </div>
      <Skeleton className="aspect-[16/10] w-full !rounded-2xl" />
      <div className="flex items-center justify-between border-t border-line pt-3">
        <Skeleton className="h-8 w-24" />
        <Skeleton className="h-8 w-20" />
        <Skeleton className="h-8 w-16" />
      </div>
    </div>
  );
}

export function PageLoader() {
  return (
    <div className="p-6 space-y-4 max-w-4xl mx-auto" role="status" aria-label="Loading">
      <Skeleton className="h-8 w-56" />
      <Skeleton className="h-4 w-80 max-w-full" />
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
        <Skeleton className="h-36 w-full" />
        <Skeleton className="h-36 w-full" />
      </div>
      <Skeleton className="h-52 w-full" />
    </div>
  );
}
