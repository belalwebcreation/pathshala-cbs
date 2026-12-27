import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router-dom';
import { ArrowLeft, LogOut, Menu, ShieldCheck, X } from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { ThemeToggle } from '@/components/common/ThemeToggle';
import { LanguageToggle } from '@/components/common/LanguageToggle';
import { Badge } from '@/components/common/Badge';
import { getAdminNavGroups } from '@/components/navigation/navConfig';
import { useTranslation } from '@/hooks/useTranslation';
import { useAuthStore } from '@/store/useAuthStore';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';

function AdminSidebarContent({ groups, isBangla, onNavigate }) {
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  return (
    <div className="flex flex-col h-full">
      <div className="px-4 py-4 border-b border-line flex items-center justify-between gap-2">
        <BrandLogo to={ROUTES.ADMIN} />
        <Badge tone="accent" className="shrink-0">
          Admin
        </Badge>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Admin navigation">
        {groups.map((group) => (
          <div key={group.labelEn} className="space-y-1">
            <p className="px-3 text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
              {isBangla ? group.labelBn : group.labelEn}
            </p>
            {group.items.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      'flex items-center gap-3 px-3 py-2 rounded-xl text-sm font-medium transition-colors',
                      isActive
                        ? 'bg-primary text-white shadow-sm'
                        : 'text-ink-muted hover:text-ink hover:bg-surface-muted'
                    )
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </NavLink>
              );
            })}
          </div>
        ))}
      </nav>

      <div className="p-3 border-t border-line space-y-1">
        {user && (
          <p className="px-3 py-1 text-xs text-ink-muted truncate">
            {user.fullName} (@{user.username}) · {user.role}
          </p>
        )}
        <Link
          to={ROUTES.FEED}
          className="flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{isBangla ? 'ফিডে ফিরে যান' : 'Back to Feed'}</span>
        </Link>
        <button
          type="button"
          onClick={() => logout().catch(() => {})}
          className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-sm font-medium text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors cursor-pointer"
        >
          <LogOut className="h-4 w-4" />
          <span>{isBangla ? 'লগআউট' : 'Sign Out'}</span>
        </button>
      </div>
    </div>
  );
}

export function AdminLayout() {
  const { t, isBangla } = useTranslation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const groups = getAdminNavGroups(t);

  return (
    <div className="min-h-screen bg-bg text-ink flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-line bg-surface sticky top-0 h-screen">
        <AdminSidebarContent groups={groups} isBangla={isBangla} />
      </aside>

      {/* Mobile drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setSidebarOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-surface border-r border-line h-full flex flex-col">
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              aria-label={t.actions.closeMenu}
              className="absolute top-4 right-3 h-8 w-8 rounded-lg inline-flex items-center justify-center text-ink-muted hover:bg-surface-muted cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
            <AdminSidebarContent
              groups={groups}
              isBangla={isBangla}
              onNavigate={() => setSidebarOpen(false)}
            />
          </aside>
        </div>
      )}

      {/* Main area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 border-b border-line bg-surface/90 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              aria-label={t.actions.openMenu}
              className="lg:hidden inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-ink hover:bg-surface-muted cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck className="h-5 w-5 text-secondary shrink-0" />
              <span className="font-semibold text-sm sm:text-base truncate">
                {isBangla ? 'অ্যাডমিন ও মডারেশন প্যানেল' : 'Admin & Moderation Console'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <LanguageToggle />
            <ThemeToggle />
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
