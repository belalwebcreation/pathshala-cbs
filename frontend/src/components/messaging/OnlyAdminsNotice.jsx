import { Lock } from 'lucide-react';
import { cn } from '@/utils/cn';

/** Notice shown in place of an enabled composer in only-admins groups. */
export function OnlyAdminsNotice({ className }) {
  return (
    <p
      role="note"
      className={cn(
        'flex items-center justify-center gap-1.5 px-3 py-2 text-center text-xs font-medium text-ink-muted',
        className
      )}
    >
      <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>শুধু অ্যাডমিনরা মেসেজ পাঠাতে পারবেন / Only admins can send messages</span>
    </p>
  );
}
