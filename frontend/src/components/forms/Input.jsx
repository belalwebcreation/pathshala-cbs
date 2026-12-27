import { cn } from '@/utils/cn';

export function Input({
  label,
  error,
  hint,
  id,
  className,
  labelClassName,
  ...props
}) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label
          htmlFor={id}
          className={cn('block text-sm font-medium text-ink', labelClassName)}
        >
          {label}
        </label>
      )}
      <input
        id={id}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={cn(
          'w-full h-11 px-3.5 rounded-xl border bg-surface text-sm text-ink placeholder:text-ink-muted transition-colors focus:outline-none focus:ring-2',
          error
            ? 'border-danger focus:ring-danger/25 focus:border-danger'
            : 'border-line focus:ring-secondary/25 focus:border-secondary',
          className
        )}
        {...props}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
      {!error && hint && (
        <p id={`${id}-hint`} className="text-xs text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  );
}

export function Textarea({ label, error, hint, id, className, rows = 3, ...props }) {
  return (
    <div className="space-y-1.5">
      {label && (
        <label htmlFor={id} className="block text-sm font-medium text-ink">
          {label}
        </label>
      )}
      <textarea
        id={id}
        rows={rows}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : hint ? `${id}-hint` : undefined}
        className={cn(
          'w-full p-3.5 rounded-xl border bg-surface text-sm text-ink placeholder:text-ink-muted transition-colors focus:outline-none focus:ring-2 resize-y',
          error
            ? 'border-danger focus:ring-danger/25 focus:border-danger'
            : 'border-line focus:ring-secondary/25 focus:border-secondary',
          className
        )}
        {...props}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs font-medium text-danger">
          {error}
        </p>
      )}
      {!error && hint && (
        <p id={`${id}-hint`} className="text-xs text-ink-muted">
          {hint}
        </p>
      )}
    </div>
  );
}
