import { cn } from '@/utils/cn';

export function Card({ children, className, ...props }) {
  return (
    <div className={cn('card-surface', className)} {...props}>
      {children}
    </div>
  );
}

export function CardHeader({ children, className }) {
  return (
    <div className={cn('px-5 py-4 border-b border-line flex items-center justify-between gap-3', className)}>
      {children}
    </div>
  );
}

export function CardContent({ children, className }) {
  return <div className={cn('p-5', className)}>{children}</div>;
}
