import { cn } from '@/utils/cn';

const TONE_CLASSES = {
  primary: 'bg-primary/10 text-primary dark:bg-secondary/20 dark:text-blue-200',
  secondary: 'bg-secondary/10 text-secondary dark:bg-secondary/25 dark:text-blue-200',
  accent: 'bg-accent/20 text-[#8A5A0A] dark:bg-accent/20 dark:text-amber-300',
  success: 'bg-success/10 text-success dark:text-emerald-300',
  warning: 'bg-warning/15 text-amber-700 dark:text-amber-300',
  danger: 'bg-danger/10 text-danger dark:text-red-300',
  neutral: 'bg-surface-muted text-ink-muted',
};

export function Badge({ children, tone = 'neutral', className }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        TONE_CLASSES[tone] || TONE_CLASSES.neutral,
        className
      )}
    >
      {children}
    </span>
  );
}
