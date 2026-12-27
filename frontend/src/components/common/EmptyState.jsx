import { BookOpen } from 'lucide-react';
import { cn } from '@/utils/cn';

export function EmptyState({
  icon = BookOpen,
  title,
  description,
  badge,
  action,
  className,
}) {
  const Icon = icon;
  return (
    <div
      className={cn(
        'card-surface p-8 sm:p-10 text-center flex flex-col items-center justify-center gap-3',
        className
      )}
    >
      <div className="h-12 w-12 rounded-2xl bg-primary/10 dark:bg-secondary/20 text-primary dark:text-blue-200 flex items-center justify-center">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </div>
      {badge}
      <h3 className="text-lg font-semibold text-ink">{title}</h3>
      {description && (
        <p className="text-sm text-ink-muted max-w-md leading-relaxed">{description}</p>
      )}
      {action && <div className="pt-2">{action}</div>}
    </div>
  );
}
