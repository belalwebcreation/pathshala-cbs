import { useRef, useState } from 'react';
import { ThumbsUp } from 'lucide-react';
import { AnimatePresence, motion as Motion } from 'framer-motion';
import { REACTIONS } from '@/constants';
import { useTranslation } from '@/hooks/useTranslation';
import { cn } from '@/utils/cn';

const COLORS = {
  like: 'text-blue-600 bg-blue-50 dark:bg-blue-500/15',
  love: 'text-red-600 bg-red-50 dark:bg-red-500/15',
  care: 'text-amber-600 bg-amber-50 dark:bg-amber-500/15',
  haha: 'text-yellow-600 bg-yellow-50 dark:bg-yellow-500/15',
  wow: 'text-yellow-600 bg-yellow-50 dark:bg-yellow-500/15',
  sad: 'text-yellow-700 bg-yellow-50 dark:bg-yellow-500/15',
  insightful: 'text-amber-600 bg-amber-50 dark:bg-amber-500/15',
};

export function ReactionPicker({ activeReaction, onSelect }) {
  const { isBangla } = useTranslation();
  const [open, setOpen] = useState(false);
  const pressTimer = useRef(null);
  const longPressed = useRef(false);
  const activeMeta = REACTIONS.find((r) => r.key === activeReaction);

  const startPress = () => {
    longPressed.current = false;
    pressTimer.current = setTimeout(() => {
      longPressed.current = true;
      setOpen(true);
    }, 400);
  };
  const endPress = () => clearTimeout(pressTimer.current);

  return (
    <div
      className="relative"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
    >
      <AnimatePresence>
        {open && (
          <Motion.div
            initial={{ opacity: 0, y: 6, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.95 }}
            transition={{ duration: 0.14 }}
            role="menu"
            aria-label={isBangla ? 'রিঅ্যাকশন নির্বাচন করুন' : 'Choose a reaction'}
            className="absolute bottom-full left-0 z-50 pb-2"
          >
            <div className="flex items-center gap-1 p-1.5 rounded-2xl border border-line bg-surface shadow-xl">
              {REACTIONS.map((reaction) => (
                <button
                  key={reaction.key}
                  type="button"
                  role="menuitem"
                  title={isBangla ? reaction.labelBn : reaction.labelEn}
                  aria-label={isBangla ? reaction.labelBn : reaction.labelEn}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelect(reaction.key);
                    setOpen(false);
                  }}
                  className={cn(
                    'h-10 w-10 rounded-xl inline-flex items-center justify-center text-xl transition-transform hover:scale-125 active:scale-110 hover:bg-surface-muted cursor-pointer touch-manipulation',
                    activeReaction === reaction.key && 'bg-primary/10 ring-2 ring-primary/40 scale-110'
                  )}
                >
                  <span role="img" aria-hidden="true">{reaction.emoji}</span>
                </button>
              ))}
            </div>
          </Motion.div>
        )}
      </AnimatePresence>

      <button
        type="button"
        aria-pressed={Boolean(activeMeta)}
        onClick={() => {
          if (longPressed.current) return;
          onSelect(activeReaction || 'like');
        }}
        onPointerDown={startPress}
        onPointerUp={endPress}
        onPointerLeave={endPress}
        onContextMenu={(e) => { e.preventDefault(); setOpen(true); }}
        onFocus={() => setOpen(true)}
        className={cn(
          'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium transition-colors cursor-pointer touch-manipulation select-none',
          activeMeta
            ? cn(COLORS[activeMeta.key], 'font-bold ring-1 ring-current/20')
            : 'text-ink-muted hover:text-ink hover:bg-surface-muted'
        )}
      >
        {activeMeta ? (
          <span className="text-base leading-none" aria-hidden="true">{activeMeta.emoji}</span>
        ) : (
          <ThumbsUp className="h-4 w-4" aria-hidden="true" />
        )}
        <span>{activeMeta ? (isBangla ? activeMeta.labelBn : activeMeta.labelEn) : isBangla ? 'রিঅ্যাক্ট' : 'React'}</span>
      </button>
    </div>
  );
}
