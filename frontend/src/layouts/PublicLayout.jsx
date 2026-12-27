import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { Menu, X } from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { Button } from '@/components/common/Button';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { LanguageToggle } from '@/components/common/LanguageToggle';
import { useTranslation } from '@/hooks/useTranslation';
import { useAuthStore } from '@/store/useAuthStore';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';

export function PublicLayout() {
  const { t, isBangla } = useTranslation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);

  const navLinks = [
    { to: ROUTES.HOME, label: t.nav.home, end: true },
    { to: ROUTES.ABOUT, label: t.nav.about },
    { to: ROUTES.GUIDELINES, label: t.nav.guidelines },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-bg text-ink">
      <header className="sticky top-0 z-40 border-b border-line bg-surface/85 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <BrandLogo to={ROUTES.HOME} />

          <nav className="hidden md:flex items-center gap-1" aria-label="Public navigation">
            {navLinks.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'px-3.5 py-2 rounded-xl text-sm font-medium transition-colors',
                    isActive
                      ? 'bg-primary/10 text-primary dark:bg-secondary/20 dark:text-blue-200'
                      : 'text-ink-muted hover:text-ink hover:bg-surface-muted'
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <LanguageToggle />
            <ThemeToggle />
            <div className="hidden sm:flex items-center gap-2 pl-1">
              {user ? (
                <>
                  <Link to={ROUTES.FEED}>
                    <Button variant="primary" size="sm">
                      {t.nav.feed}
                    </Button>
                  </Link>
                  <Button variant="ghost" size="sm" onClick={() => logout().catch(() => {})}>
                    {isBangla ? 'লগআউট' : 'Sign Out'}
                  </Button>
                </>
              ) : (
                <>
                  <Link to={ROUTES.LOGIN}>
                    <Button variant="ghost" size="sm">
                      {t.nav.login}
                    </Button>
                  </Link>
                  <Link to={ROUTES.REGISTER}>
                    <Button variant="primary" size="sm">
                      {t.nav.join}
                    </Button>
                  </Link>
                </>
              )}
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label={mobileMenuOpen ? t.actions.closeMenu : t.actions.openMenu}
              aria-expanded={mobileMenuOpen}
              className="md:hidden inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-ink hover:bg-surface-muted cursor-pointer"
            >
              {mobileMenuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-line bg-surface px-4 py-4 space-y-2">
            {navLinks.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={() => setMobileMenuOpen(false)}
                className={({ isActive }) =>
                  cn(
                    'block px-3.5 py-2.5 rounded-xl text-sm font-medium',
                    isActive
                      ? 'bg-primary/10 text-primary dark:bg-secondary/20 dark:text-blue-200'
                      : 'text-ink-muted hover:bg-surface-muted'
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
            <div className="flex gap-2 pt-2 border-t border-line">
              {user ? (
                <>
                  <Link to={ROUTES.FEED} className="flex-1" onClick={() => setMobileMenuOpen(false)}>
                    <Button variant="primary" className="w-full">
                      {t.nav.feed}
                    </Button>
                  </Link>
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      logout().catch(() => {});
                    }}
                  >
                    {isBangla ? 'লগআউট' : 'Sign Out'}
                  </Button>
                </>
              ) : (
                <>
                  <Link to={ROUTES.LOGIN} className="flex-1" onClick={() => setMobileMenuOpen(false)}>
                    <Button variant="outline" className="w-full">
                      {t.nav.login}
                    </Button>
                  </Link>
                  <Link to={ROUTES.REGISTER} className="flex-1" onClick={() => setMobileMenuOpen(false)}>
                    <Button variant="primary" className="w-full">
                      {t.nav.join}
                    </Button>
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="border-t border-line bg-surface mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-ink-muted">
          <div className="flex flex-col sm:flex-row items-center gap-2 text-center sm:text-left">
            <span className="font-semibold text-primary dark:text-white">{t.brand}</span>
            <span className="hidden sm:inline">•</span>
            <span>
              © {new Date().getFullYear()} {isBangla ? 'সর্বস্বত্ব সংরক্ষিত।' : 'All rights reserved.'}
            </span>
          </div>
          <nav className="flex flex-wrap items-center justify-center gap-4" aria-label="Footer navigation">
            <Link to={ROUTES.GUIDELINES} className="hover:text-ink transition-colors">
              {t.footer.guidelines}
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
