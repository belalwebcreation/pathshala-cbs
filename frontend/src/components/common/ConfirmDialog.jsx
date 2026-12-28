import { useEffect } from 'react';
import { Button } from '@/components/common/Button';
import { useTranslation } from '@/hooks/useTranslation';

/**
 * Small confirmation modal (no modal primitive existed in the codebase).
 * Escape / backdrop click cancels; focus lands on Cancel so an accidental
 * Enter never confirms a destructive action.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel,
  danger = true,
  isLoading = false,
  onConfirm,
  onCancel,
}) {
  const { isBangla } = useTranslation();

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') onCancel?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onCancel}
      role="presentation"
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-label={title}
        className="w-full max-w-sm rounded-2xl border border-line bg-surface p-5 space-y-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-1.5">
          <h2 className="text-base font-semibold text-ink">{title}</h2>
          {description && <p className="text-sm text-ink-muted leading-relaxed">{description}</p>}
        </div>
        <div className="flex justify-end gap-2">
          <Button autoFocus variant="ghost" size="sm" onClick={onCancel} disabled={isLoading}>
            {cancelLabel || (isBangla ? 'বাতিল' : 'Cancel')}
          </Button>
          <Button
            variant={danger ? 'danger' : 'primary'}
            size="sm"
            onClick={onConfirm}
            isLoading={isLoading}
          >
            {confirmLabel || (isBangla ? 'নিশ্চিত করুন' : 'Confirm')}
          </Button>
        </div>
      </div>
    </div>
  );
}
