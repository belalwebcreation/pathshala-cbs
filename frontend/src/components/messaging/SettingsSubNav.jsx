import { NavLink } from 'react-router-dom';
import { HardDrive, Lock, Settings } from 'lucide-react';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';

const SETTINGS_TABS = [
  { to: ROUTES.SETTINGS, bn: 'অ্যাকাউন্ট', en: 'Account', icon: Settings, end: true },
  { to: ROUTES.STORAGE_SETTINGS, bn: 'Google Drive স্টোরেজ', en: 'Storage & Drive', icon: HardDrive, end: false },
  { to: ROUTES.PRIVACY_SETTINGS, bn: 'গোপনীয়তা', en: 'Privacy', icon: Lock, end: false },
];

export function SettingsSubNav() {
  const { isBangla } = useTranslation();

  return (
    <nav
      aria-label="Settings sections"
      className="flex items-center gap-2 overflow-x-auto pb-1"
    >
      {SETTINGS_TABS.map((tab) => {
        const Icon = tab.icon;
        return (
          <NavLink
            key={tab.to}
            to={tab.to}
            end={tab.end}
            className={({ isActive }) =>
              cn(
                'inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium border whitespace-nowrap transition-colors shrink-0',
                isActive
                  ? 'bg-primary text-white border-primary shadow-sm'
                  : 'bg-surface text-ink-muted border-line hover:text-ink hover:bg-surface-muted'
              )
            }
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{isBangla ? tab.bn : tab.en}</span>
          </NavLink>
        );
      })}
    </nav>
  );
}
