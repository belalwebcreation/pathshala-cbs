import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, Globe, LogOut, Moon, Settings, ShieldCheck, Sun, UserRound } from 'lucide-react';
import { Avatar } from '@/components/common/Avatar';
import { ROUTES } from '@/constants/routes';
import { useTranslation } from '@/hooks/useTranslation';
import { useAuthStore } from '@/store/useAuthStore';
import { useUiStore } from '@/store/useUiStore';
import { cn } from '@/utils/cn';

const ADMIN_ROLES = ['super_admin', 'admin', 'moderator', 'content_moderator', 'community_manager'];
const ROLE_LABEL = {
  super_admin: ['সুপার অ্যাডমিন', 'Super Admin'], admin: ['অ্যাডমিন', 'Admin'],
  moderator: ['মডারেটর', 'Moderator'], content_moderator: ['কনটেন্ট মডারেটর', 'Content Moderator'],
  community_manager: ['কমিউনিটি ম্যানেজার', 'Community Manager'], member: ['সদস্য', 'Member'],
};

export function UserMenu() {
  const { isBangla } = useTranslation();
  const location = useLocation();
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const toggleLang = useUiStore((s) => s.toggleLang);
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const rootRef = useRef(null);
  const isDark = theme === 'dark';
  const isAdmin = ADMIN_ROLES.includes(user?.role);
  const role = (ROLE_LABEL[user?.role] || ROLE_LABEL.member)[isBangla ? 0 : 1];

  useEffect(() => { setOpen(false); }, [location.pathname]);
  useEffect(() => {
    if (!open) return undefined;
    const raf = requestAnimationFrame(() => setMounted(true));
    const onPointer = (e) => { if (!rootRef.current?.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => { cancelAnimationFrame(raf); setMounted(false); document.removeEventListener('pointerdown', onPointer); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const item = 'flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-ink transition hover:bg-surface-muted active:scale-[0.99] cursor-pointer text-left';
  const iconBox = 'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-surface-muted text-ink-muted';

  return (
    <div ref={rootRef} className="relative">
      <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="menu" aria-expanded={open}
        aria-label={isBangla ? 'অ্যাকাউন্ট মেনু' : 'Account menu'}
        className={cn('group inline-flex items-center gap-1 rounded-full p-0.5 transition active:scale-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-secondary cursor-pointer', open && 'ring-2 ring-secondary/60')}>
        <Avatar name={user?.fullName || 'সদস্য'} src={user?.avatarUrl} size="sm" className="transition group-hover:brightness-105" />
        <ChevronDown className={cn('hidden h-3.5 w-3.5 text-ink-muted transition-transform duration-200 min-[480px]:block', open && 'rotate-180')} />
      </button>

      {open && (
        <div role="menu" aria-label={isBangla ? 'অ্যাকাউন্ট' : 'Account'}
          className={cn('absolute right-0 top-[calc(100%+10px)] z-[90] w-[min(320px,calc(100vw-24px))] origin-top-right overflow-hidden rounded-3xl border border-line bg-surface shadow-2xl shadow-slate-950/20 transition-all duration-200 ease-out',
            mounted ? 'translate-y-0 scale-100 opacity-100' : '-translate-y-1 scale-[0.97] opacity-0')}>
          <Link to={ROUTES.PROFILE} onClick={() => setOpen(false)} className="m-2 flex items-center gap-3 rounded-2xl p-3 shadow-sm ring-1 ring-line transition hover:bg-surface-muted">
            <Avatar name={user?.fullName || 'সদস্য'} src={user?.avatarUrl} size="lg" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-bold text-ink">{user?.fullName || (isBangla ? 'সদস্য' : 'Member')}</span>
              <span className="block truncate text-xs text-ink-muted">{user?.username ? `@${user.username}` : user?.email || ''}</span>
              <span className="mt-1 inline-flex rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary dark:text-blue-200">{role}</span>
            </span>
          </Link>

          <div className="space-y-0.5 px-2 pb-2">
            <Link role="menuitem" to={ROUTES.PROFILE} onClick={() => setOpen(false)} className={item}>
              <span className={iconBox}><UserRound className="h-4 w-4" /></span>{isBangla ? 'প্রোফাইল দেখুন' : 'View Profile'}
            </Link>
            <Link role="menuitem" to={ROUTES.SETTINGS} onClick={() => setOpen(false)} className={item}>
              <span className={iconBox}><Settings className="h-4 w-4" /></span>{isBangla ? 'সেটিংস' : 'Settings'}
            </Link>
            {isAdmin && (
              <Link role="menuitem" to={ROUTES.ADMIN} onClick={() => setOpen(false)} className={item}>
                <span className={cn(iconBox, 'bg-accent/15 text-accent-hover')}><ShieldCheck className="h-4 w-4" /></span>
                {isBangla ? 'অ্যাডমিন প্যানেল' : 'Admin Panel'}
              </Link>
            )}
          </div>

          <div className="space-y-0.5 border-t border-line px-2 py-2">
            <button type="button" role="menuitem" onClick={toggleTheme} className={item} aria-label={isDark ? 'Light mode' : 'Dark mode'}>
              <span className={iconBox}>{isDark ? <Sun className="h-4 w-4 text-accent" /> : <Moon className="h-4 w-4" />}</span>
              <span className="flex-1">{isBangla ? (isDark ? 'লাইট মোড' : 'ডার্ক মোড') : (isDark ? 'Light mode' : 'Dark mode')}</span>
              <span className={cn('relative h-6 w-11 shrink-0 rounded-full transition-colors', isDark ? 'bg-primary' : 'bg-surface-muted ring-1 ring-line')}>
                <span className={cn('absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all', isDark ? 'left-[22px]' : 'left-0.5')} />
              </span>
            </button>
            <button type="button" role="menuitem" onClick={toggleLang} className={item}>
              <span className={iconBox}><Globe className="h-4 w-4" /></span>
              <span className="flex-1">{isBangla ? 'ভাষা' : 'Language'}</span>
              <span className="text-xs font-bold text-ink-muted">{isBangla ? 'বাংলা' : 'English'}</span>
            </button>
          </div>

          <div className="border-t border-line px-2 py-2">
            <button type="button" role="menuitem" onClick={() => { setOpen(false); logout().catch(() => {}); }}
              className={cn(item, 'text-danger hover:bg-danger/10')}>
              <span className={cn(iconBox, 'bg-danger/10 text-danger')}><LogOut className="h-4 w-4" /></span>
              {isBangla ? 'লগআউট' : 'Log out'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
