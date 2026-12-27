import { Link } from 'react-router-dom';
import { cn } from '@/utils/cn';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';

export function BrandLogo({ to = ROUTES.HOME, compact = false, className }) {
  const { t, isBangla } = useTranslation();

  return (
    <Link
      to={to}
      className={cn(
        'inline-flex items-center gap-2.5 font-semibold tracking-tight text-ink focus:outline-none focus-visible:ring-2 focus-visible:ring-secondary rounded-lg',
        className
      )}
    >
      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary shadow-sm">
        <svg viewBox="0 0 64 64" className="h-6 w-6" fill="none" aria-hidden="true">
          <path
            d="M14 18C14 16.895 14.895 16 16 16H27.5C30 16 32 18 32 20.5V48C30.6 46.5 28.7 45.8 26.5 45.8H16C14.895 45.8 14 44.9 14 43.8V18Z"
            fill="#FFFFFF"
            fillOpacity="0.95"
          />
          <path
            d="M50 18C50 16.895 49.105 16 48 16H36.5C34 16 32 18 32 20.5V48C33.4 46.5 35.3 45.8 37.5 45.8H48C49.105 45.8 50 44.9 50 43.8V18Z"
            fill="#E8A83E"
          />
          <circle cx="32" cy="12" r="3.2" fill="#E8A83E" />
        </svg>
      </span>
      {!compact && (
        <span className="flex flex-col leading-none">
          <span className="text-base sm:text-lg font-bold text-primary dark:text-white">
            {t.brand}
          </span>
          <span className="text-[11px] font-medium text-ink-muted mt-0.5">
            {isBangla ? 'Pathshala CBS' : 'পাঠশালা CBS'}
          </span>
        </span>
      )}
    </Link>
  );
}
