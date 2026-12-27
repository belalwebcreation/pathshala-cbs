import { Languages } from 'lucide-react';
import { useUiStore } from '@/store/useUiStore';
import { useTranslation } from '@/hooks/useTranslation';
import { cn } from '@/utils/cn';

export function LanguageToggle({ className }) {
  const toggleLang = useUiStore((s) => s.toggleLang);
  const { t } = useTranslation();

  return (
    <button
      type="button"
      onClick={toggleLang}
      aria-label={`Switch language to ${t.actions.switchLang}`}
      className={cn(
        'inline-flex h-9 items-center gap-1.5 px-3 rounded-xl border border-line bg-surface text-xs font-semibold text-ink hover:bg-surface-muted transition-colors cursor-pointer whitespace-nowrap',
        className
      )}
    >
      <Languages className="h-3.5 w-3.5 text-secondary" aria-hidden="true" />
      <span>{t.actions.switchLang}</span>
    </button>
  );
}
