import { useState } from 'react';
import { ThumbsUp } from 'lucide-react';
import { AnimatePresence, motion as Motion } from 'framer-motion';
import { REACTIONS } from '@/constants';
import { useTranslation } from '@/hooks/useTranslation';
import { cn } from '@/utils/cn';

export function ReactionPicker({ activeReaction, onSelect }) {
  const { isBangla } = useTranslation();
  const [open, setOpen] = useState(false);

  const activeMeta = REACTIONS.find((r) => r.key === activeReaction);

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
            className="absolute bottom-full left-0 mb-2 z-30 flex items-center gap-1 p-1.5 rounded-2xl border border-line bg-surface shadow-lg"
          >
            {REACTIONS.map((reaction) => (
              <button
                key={reaction.key}
                type="button"
                role="menuitem"
                title={isBangla ? reaction.labelBn : reaction.labelEn}
                aria-label={isBangla ? reaction.labelBn : reaction.labelEn}
                onClick={() => {
                  onSelect(reaction.key);
                  setOpen(false);
                }}
                className={cn(
                  'h-9 w-9 rounded-xl inline-flex items-center justify-center text-lg transition-transform hover:scale-125 hover:bg-surface-muted cursor-pointer',
                  activeReaction === reaction.key && 'bg-primary/10 ring-2 ring-primary/30'
                )}
              >
                <span role="img" aria-hidden="true">
                  {reaction.emoji}
                </span>
              </button>
            ))}
          </Motion.div>
        )}
      </AnimatePresence>

      <button
        type="button"
        onClick={() => onSelect(activeReaction || 'like')}
        onFocus={() => setOpen(true)}
        className={cn(
          'inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium transition-colors cursor-pointer',
          activeMeta
            ? 'text-secondary bg-secondary/10 font-semibold'
            : 'text-ink-muted hover:text-ink hover:bg-surface-muted'
        )}
      >
        {activeMeta ? (
          <span className="text-base leading-none" aria-hidden="true">
            {activeMeta.emoji}
          </span>
        ) : (
          <ThumbsUp className="h-4 w-4" aria-hidden="true" />
        )}
        <span>
          {activeMeta
            ? isBangla
              ? activeMeta.labelBn
              : activeMeta.labelEn
            : isBangla
              ? 'রিঅ্যাক্ট'
              : 'React'}
        </span>
      </button>
    </div>
  );
}
