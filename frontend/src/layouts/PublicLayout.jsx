import { Link, Outlet } from 'react-router-dom';
import { BrandLogo } from '@/components/common/BrandLogo';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { LanguageToggle } from '@/components/common/LanguageToggle';
import { useTranslation } from '@/hooks/useTranslation';
import { AppSmartBanner } from '@/components/common/AppDownloadCard';
import { APP_DOWNLOAD } from '@/config/appDownload';
import { ROUTES } from '@/constants/routes';

/**
 * Minimal public shell: the site opens straight on the login page, so
 * there is no public nav menu any more — just brand, language and theme.
 * Privacy/Terms stay as small footer links (OAuth providers require them).
 */
export function PublicLayout() {
  const { t, isBangla } = useTranslation();
  const { developer } = APP_DOWNLOAD;

  return (
    <div className="min-h-screen flex flex-col bg-bg text-ink">
      <AppSmartBanner />
      <header className="sticky top-0 z-40 border-b border-line/70 bg-surface/80 backdrop-blur-xl">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <BrandLogo to={ROUTES.LOGIN} />
          <div className="flex items-center gap-2">
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col">
        <Outlet />
      </main>

      <footer className="border-t border-line/70 bg-surface/60">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-ink-muted">
          <span>
            © {new Date().getFullYear()} {t.brand}
            {' • '}
            {isBangla ? 'ডেভেলপমেন্ট: ' : 'Developed by '}
            <span className="font-semibold text-ink">{developer.name}</span>
            {' ('}
            <a
              href={developer.url}
              target="_blank"
              rel="noreferrer"
              className="font-semibold hover:text-ink transition-colors"
            >
              {developer.brand}
            </a>
            {')'}
          </span>
          <nav className="flex items-center gap-5" aria-label="Legal">
            <Link to={ROUTES.DOWNLOAD} className="font-semibold hover:text-ink transition-colors">
              {isBangla ? 'Android অ্যাপ' : 'Android App'}
            </Link>
            <Link to={ROUTES.PRIVACY} className="hover:text-ink transition-colors">
              {t.footer.privacy}
            </Link>
            <Link to={ROUTES.TERMS} className="hover:text-ink transition-colors">
              {t.footer.terms}
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
