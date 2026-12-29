import { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  Menu,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { BrandLogo } from '@/components/common/BrandLogo';
import { UserMenu } from '@/components/navigation/UserMenu';
import { MessengerPanel } from '@/components/messaging/MessengerPanel';
import { NotificationPanel } from '@/components/notifications/NotificationPanel';
import { Badge } from '@/components/common/Badge';
import { Avatar } from '@/components/common/Avatar';
import {
  getMemberNavItems,
  getTopNavItems,
  getMobileBottomNavItems,
} from '@/components/navigation/navConfig';
import { useTranslation } from '@/hooks/useTranslation';
import { useAuthStore } from '@/store/useAuthStore';
import { DISCUSSION_CATEGORIES } from '@/constants';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';
import { FloatingMessenger } from '@/components/messaging/FloatingMessenger';
import { useFeedStore } from '@/store/useFeedStore';

export function MemberLayout() {
  const { t, isBangla } = useTranslation();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchQuery, setSearchQuery] = useState('');

  // Keep the header box in sync when landing on /explore?q=...
  useEffect(() => {
    if (location.pathname === ROUTES.EXPLORE) {
      setSearchQuery(new URLSearchParams(location.search).get('q') || '');
    }
  }, [location.pathname, location.search]);

  const handleSearchSubmit = (event) => {
    event.preventDefault();
    const q = searchQuery.trim();
    navigate(q ? `${ROUTES.EXPLORE}?q=${encodeURIComponent(q)}` : ROUTES.EXPLORE);
  };
  const user = useAuthStore((s) => s.user);
  // Announcements have their own slice: the sidebar used to filter
  // whatever list (feed tab/profile/discussions) happened to be in
  // the shared posts array, and loading them would clobber it.
  const announcements = useFeedStore((s) => s.feedSlices.announcements.posts).slice(0, 3);
  const announcementsLoaded = useFeedStore((s) => s.feedSlices.announcements.hasLoaded);
  const loadFeed = useFeedStore((s) => s.loadFeed);
  useEffect(() => {
    if (!announcementsLoaded) {
      loadFeed({ postType: 'announcement' }, { slice: 'announcements' }).catch(() => {});
    }
  }, [announcementsLoaded, loadFeed]);
  const isAdmin = ['super_admin', 'admin', 'moderator', 'content_moderator', 'community_manager'].includes(
    user?.role
  );
  const [drawerOpen, setDrawerOpen] = useState(false);

  const navItems = getMemberNavItems(t, user?.role);
  const topItems = getTopNavItems(t);
  const bottomItems = getMobileBottomNavItems(t);
  const isWideWorkspace =
    location.pathname.startsWith(ROUTES.MESSAGES) ||
    location.pathname.startsWith(ROUTES.GROUPS);

  return (
    <div className="min-h-screen bg-bg text-ink flex flex-col">
      {/* Sticky top app bar */}
      <header className="sticky top-0 z-40 h-16 border-b border-line bg-surface/90 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto px-3 sm:px-6 h-full grid grid-cols-[1fr_auto] lg:grid-cols-[1fr_auto_1fr] items-center gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label={t.actions.openMenu}
              className="lg:hidden inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-surface text-ink hover:bg-surface-muted cursor-pointer"
            >
              <Menu className="h-4 w-4" />
            </button>
            <BrandLogo to={ROUTES.FEED} compact={false} className="shrink-0 [&>span:last-child]:hidden min-[480px]:[&>span:last-child]:flex" />
          <form onSubmit={handleSearchSubmit} className="hidden md:flex flex-1 max-w-[280px]" role="search">
            <label className="relative w-full">
              <span className="sr-only">{t.actions.searchPlaceholder}</span>
              <Search
                className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted pointer-events-none"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={t.actions.searchPlaceholder}
                className="w-full h-10 pl-10 pr-4 rounded-xl border border-line bg-bg text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-secondary/40 focus:border-secondary transition"
              />
            </label>
          </form>
          </div>

          {/* Facebook-style center navigation */}
          <nav aria-label="Primary" className="hidden lg:flex items-stretch h-full">
            {topItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink key={item.to} to={item.to} title={item.label} aria-label={item.label}
                  className={({ isActive }) => cn(
                    'relative flex w-[104px] xl:w-[120px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors rounded-lg my-1',
                    isActive ? 'text-primary' : 'text-ink-muted hover:bg-surface-muted hover:text-ink'
                  )}>
                  {({ isActive }) => (<>
                    <Icon className="h-6 w-6" />
                    <span className="truncate max-w-full px-1">{item.label}</span>
                    {isActive && <span className="absolute -bottom-1 inset-x-0 h-[3px] rounded-full bg-primary" />}
                  </>)}
                </NavLink>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 justify-self-end">
            <Link
              to={ROUTES.EXPLORE}
              aria-label={t.actions.searchPlaceholder}
              className="md:hidden inline-flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-surface text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors"
            >
              <Search className="h-4 w-4" />
            </Link>
            <NotificationPanel />
            <MessengerPanel />
            <UserMenu />
          </div>
        </div>
      </header>

      {/* Mobile navigation drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setDrawerOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 w-72 max-w-[85vw] bg-surface border-r border-line h-full flex flex-col p-4 overflow-y-auto">
            <div className="flex items-center justify-between pb-4 mb-3 border-b border-line">
              <BrandLogo to={ROUTES.FEED} />
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                aria-label={t.actions.closeMenu}
                className="h-8 w-8 rounded-lg inline-flex items-center justify-center text-ink-muted hover:bg-surface-muted cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <nav className="space-y-1 flex-1" aria-label="Mobile member navigation">
              {[...topItems, ...navItems].map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setDrawerOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-3 px-3 py-2.5 rounded-xl text-[15px] font-medium transition-colors',
                        isActive
                          ? 'bg-primary/10 text-primary dark:text-blue-200 shadow-none'
                          : 'text-ink hover:bg-surface-muted'
                      )
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
            <div className="pt-3 mt-3 border-t border-line space-y-2">
              {isAdmin && (
              <Link
                to={ROUTES.ADMIN}
                onClick={() => setDrawerOpen(false)}
                className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-accent-hover bg-accent/15 hover:bg-accent/25 transition-colors"
              >
                <ShieldCheck className="h-4 w-4 shrink-0" />
                <span>{t.nav.admin}</span>
              </Link>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Main responsive shell */}
      <div
        className={cn(
          'max-w-[1440px] w-full mx-auto flex-1 px-3 sm:px-6 py-5 pb-24 lg:pb-8 grid gap-6',
          isWideWorkspace
            ? 'grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)]'
            : 'grid-cols-1 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[240px_minmax(0,1fr)_300px]'
        )}
      >
        {/* Desktop left navigation sidebar */}
        <aside className="hidden lg:block">
          <div className="sticky top-21 space-y-4">
            <Link to={ROUTES.PROFILE} className="flex items-center gap-3 px-3 py-2.5 rounded-xl hover:bg-surface-muted transition-colors">
              <Avatar src={user?.avatarUrl} name={user?.fullName} size="sm" />
              <span className="font-semibold text-[15px] text-ink truncate">{user?.fullName}</span>
            </Link>
            <nav className="p-1 space-y-0.5" aria-label="Member navigation">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    className={({ isActive }) =>
                      cn(
                        'flex items-center gap-3 px-3 py-2.5 rounded-xl text-[15px] font-medium transition-colors',
                        isActive
                          ? 'bg-primary/10 text-primary dark:text-blue-200 shadow-none'
                          : 'text-ink hover:bg-surface-muted'
                      )
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>

            {isAdmin && (
            <Link
              to={ROUTES.ADMIN}
              className="flex items-center justify-between gap-2 px-4 py-3 rounded-2xl border border-accent/40 bg-accent/10 text-sm font-semibold text-[#8A5A0A] dark:text-amber-300 hover:bg-accent/20 transition-colors"
            >
              <span className="inline-flex items-center gap-2">
                <ShieldCheck className="h-4 w-4" />
                {t.nav.admin}
              </span>
              <Badge tone="accent">Admin</Badge>
            </Link>
            )}
          </div>
        </aside>

        {/* Center main content */}
        <main className="min-w-0">
          <Outlet />
        </main>

        {/* Right community sidebar */}
        {!isWideWorkspace && (
          <aside className="hidden xl:block">
            <div className="sticky top-21 space-y-4">
              {announcements.length > 0 && (
                <div className="card-surface p-5 space-y-3">
                  <h2 className="text-sm font-semibold text-ink">{isBangla ? 'ঘোষণা' : 'Announcements'}</h2>
                  {announcements.map((post) => (
                    <Link key={post.id} to={`/posts/${post.id}`} className="block text-sm text-ink-muted hover:text-primary line-clamp-2">{post.title || post.content}</Link>
                  ))}
                </div>
              )}
              <div className="card-surface p-5 space-y-3">
                <h2 className="text-sm font-semibold text-ink">
                  {isBangla ? 'আলোচনার বিষয়সমূহ' : 'Discussion Categories'}
                </h2>
                <div className="flex flex-wrap gap-2">
                  {DISCUSSION_CATEGORIES.map((cat) => (
                    <Link
                      key={cat.slug}
                      to={`${ROUTES.DISCUSSIONS}?category=${cat.slug}`}
                      className="text-xs font-medium px-2.5 py-1 rounded-full bg-surface-muted text-ink-muted hover:bg-primary/10 hover:text-primary dark:hover:text-blue-200 transition-colors"
                    >
                      {isBangla ? cat.nameBn : cat.nameEn}
                    </Link>
                  ))}
                </div>
              </div>

              <div className="card-surface p-5 space-y-2.5">
                <Badge tone="accent">
                  {isBangla ? 'পাঠশালা নীতিমালা' : 'Community First'}
                </Badge>
                <h3 className="text-sm font-semibold text-ink">
                  {isBangla ? 'মর্যাদাপূর্ণ পাঠ-আড্ডা' : 'Respectful Literary Discourse'}
                </h3>
                <p className="text-xs text-ink-muted leading-relaxed">
                  {isBangla
                    ? 'পাঠশালা CBS সবার জন্য মুক্ত ও নিরাপদ। মতপার্থক্য থাকুক, কিন্তু শ্রদ্ধা ও যুক্তি সবসময় অটুট রাখুন।'
                    : 'Pathshala CBS is free and open to thoughtful dialogue. Keep discussions respectful and constructive.'}
                </p>
                <Link
                  to={ROUTES.GUIDELINES}
                  className="inline-block text-xs font-semibold text-secondary hover:underline pt-1"
                >
                  {isBangla ? 'সম্পূর্ণ নীতিমালা পড়ুন →' : 'Read full guidelines →'}
                </Link>
              </div>
            </div>
          </aside>
        )}
      </div>

      <FloatingMessenger />

      {/* Mobile bottom navigation bar */}
      <nav
        aria-label="Mobile bottom navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 h-16 border-t border-line bg-surface/95 backdrop-blur-md grid grid-cols-5"
      >
        {bottomItems.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                cn(
                  'flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors',
                  isActive ? 'text-primary dark:text-accent' : 'text-ink-muted'
                )
              }
            >
              <Icon className="h-5 w-5" />
              <span className="truncate max-w-[68px]">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>
    </div>
  );
}
