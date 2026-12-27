import { Card } from '@/components/common/Card';
import { cn } from '@/utils/cn';

export function StatCard({ label, value, helper, icon: Icon, tone = 'primary' }) {
  const toneClasses = {
    primary: 'bg-primary/10 text-primary dark:bg-secondary/20 dark:text-blue-200',
    secondary: 'bg-secondary/10 text-secondary',
    accent: 'bg-accent/20 text-accent-hover',
    success: 'bg-success/10 text-success',
    warning: 'bg-warning/15 text-amber-700 dark:text-amber-300',
    danger: 'bg-danger/10 text-danger',
  };

  return (
    <Card className="p-5 flex items-start justify-between gap-3">
      <div className="space-y-1 min-w-0">
        <p className="text-xs font-medium text-ink-muted truncate">{label}</p>
        <p className="text-2xl font-bold text-ink tracking-tight">{value}</p>
        {helper && <p className="text-xs text-ink-muted">{helper}</p>}
      </div>
      {Icon && (
        <span
          className={cn(
            'h-10 w-10 rounded-2xl inline-flex items-center justify-center shrink-0',
            toneClasses[tone] || toneClasses.primary
          )}
        >
          <Icon className="h-5 w-5" aria-hidden="true" />
        </span>
      )}
    </Card>
  );
}
