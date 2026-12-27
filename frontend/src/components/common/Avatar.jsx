import { cn } from '@/utils/cn';

const SIZE_MAP = {
  xs: 'h-4 w-4 text-[8px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-12 w-12 text-base',
  xl: 'h-16 w-16 text-lg',
};

function getInitials(name) {
  if (!name) return 'পা';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export function Avatar({ src, name, size = 'md', online, className }) {
  return (
    <div className={cn('relative inline-flex shrink-0', className)}>
      {src ? (
        <img
          src={src}
          alt={name || 'Member avatar'}
          className={cn('rounded-full object-cover border border-line', SIZE_MAP[size] || SIZE_MAP.md)}
        />
      ) : (
        <span
          aria-label={name || 'Member avatar'}
          className={cn(
            'inline-flex items-center justify-center rounded-full bg-primary text-white font-semibold border border-primary/20',
            SIZE_MAP[size] || SIZE_MAP.md
          )}
        >
          {getInitials(name)}
        </span>
      )}
      {typeof online === 'boolean' && (
        <span
          aria-label={online ? 'Online' : 'Offline'}
          className={cn(
            'absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full ring-2 ring-surface',
            online ? 'bg-success' : 'bg-slate-400'
          )}
        />
      )}
    </div>
  );
}
