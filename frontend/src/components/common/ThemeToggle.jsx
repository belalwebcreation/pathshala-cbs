import { Moon, Sun } from 'lucide-react';
import { useUiStore } from '@/store/useUiStore';
import { useTranslation } from '@/hooks/useTranslation';
import { cn } from '@/utils/cn';

export function ThemeToggle({ className }) {
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const { t } = useTranslation();
  const isDark = theme === 'dark';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? t.actions.lightMode : t.actions.darkMode}
      title={isDark ? t.actions.lightMode : t.actions.darkMode}
      className={cn(
        'inline-flex h-11 w-11 shrink-0 touch-manipulation items-center justify-center rounded-xl border border-line bg-surface text-ink-muted hover:text-ink hover:bg-surface-muted active:scale-95 transition cursor-pointer',
        className
      )}
    >
      {isDark ? <Sun className="h-4 w-4 text-accent" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}
