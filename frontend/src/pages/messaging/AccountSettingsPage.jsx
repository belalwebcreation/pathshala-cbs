import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate } from 'react-router-dom';
import { HardDrive, Languages, LogOut, MonitorSmartphone, Moon, Sun, Trash2, User } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Button } from '@/components/common/Button';
import { SettingsSubNav } from '@/components/messaging/SettingsSubNav';
import { useUiStore } from '@/store/useUiStore';
import { useAuthStore } from '@/store/useAuthStore';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';
import { authApi } from '@/services/api';

export function AccountSettingsPage() {
  const { isBangla } = useTranslation();
  const theme = useUiStore((s) => s.theme);
  const toggleTheme = useUiStore((s) => s.toggleTheme);
  const toggleLang = useUiStore((s) => s.toggleLang);
  const user = useAuthStore((s) => s.user);
  const logout = useAuthStore((s) => s.logout);
  const logoutAll = useAuthStore((s) => s.logoutAll);
  const navigate = useNavigate();
  const [sessions, setSessions] = useState(null);

  useEffect(() => {
    let cancelled = false;
    authApi
      .sessions()
      .then((list) => { if (!cancelled) setSessions(list); })
      .catch(() => { if (!cancelled) setSessions([]); });
    return () => { cancelled = true; };
  }, []);

  const handleLogoutAll = async () => {
    const confirmed = window.confirm(
      isBangla
        ? 'সব ডিভাইস থেকে লগআউট করবেন? এই ডিভাইস থেকেও লগআউট হয়ে যাবেন।'
        : 'Log out from all devices? You will be signed out here too.'
    );
    if (!confirmed) return;
    await logoutAll().catch(() => {});
    toast.success(isBangla ? 'সব ডিভাইস থেকে লগআউট করা হয়েছে।' : 'Signed out from all devices.');
    navigate(ROUTES.HOME, { replace: true });
  };

  const handleLogout = async () => {
    await logout().catch(() => {});
    toast.success(isBangla ? 'লগআউট করা হয়েছে।' : 'Signed out.');
    navigate(ROUTES.HOME, { replace: true });
  };

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'অ্যাকাউন্ট সেটিংস — পাঠশালা CBS' : 'Account Settings — Pathshala CBS'}</title>
      </Helmet>

      <div className="space-y-5 max-w-4xl">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'অ্যাকাউন্ট সেটিংস' : 'Account Settings'}
          </h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {isBangla
              ? 'ভাষা, থিম, সেশন ও অ্যাকাউন্ট সংক্রান্ত পছন্দসমূহ নিয়ন্ত্রণ করুন।'
              : 'Manage language, appearance, storage links, and account actions.'}
          </p>
        </div>

        <SettingsSubNav />

        <Card className="p-6 divide-y divide-line">
          <div className="pb-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <User className="h-5 w-5 text-secondary shrink-0" />
              <div>
                <p className="text-sm font-semibold text-ink">
                  {isBangla ? 'প্রোফাইল ও বায়ো' : 'Profile & Bio'}
                </p>
                <p className="text-xs text-ink-muted">
                  {isBangla ? 'নাম, ইউজারনেম, কভার ও প্রাইভেসি আপডেট করুন।' : 'Update your name, username, and cover photo.'}
                </p>
              </div>
            </div>
            <Link to={ROUTES.EDIT_PROFILE}>
              <Button variant="outline" size="sm">
                {isBangla ? 'সম্পাদনা' : 'Edit'}
              </Button>
            </Link>
          </div>

          <div className="py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <HardDrive className="h-5 w-5 text-primary dark:text-accent shrink-0" />
              <div>
                <p className="text-sm font-semibold text-ink">
                  {isBangla ? 'Google Drive মেসেজিং স্টোরেজ' : 'Google Drive Messaging Storage'}
                </p>
                <p className="text-xs text-ink-muted">
                  {isBangla ? 'ব্যক্তিগত Drive কানেক্ট, কোটা ও ব্যাকআপ ম্যানেজ করুন।' : 'Connect personal Drive and manage media storage.'}
                </p>
              </div>
            </div>
            <Link to={ROUTES.STORAGE_SETTINGS}>
              <Button variant="outline" size="sm">
                {isBangla ? 'খুলুন' : 'Manage'}
              </Button>
            </Link>
          </div>

          <div className="py-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              {theme === 'dark' ? (
                <Sun className="h-5 w-5 text-accent shrink-0" />
              ) : (
                <Moon className="h-5 w-5 text-secondary shrink-0" />
              )}
              <div>
                <p className="text-sm font-semibold text-ink">
                  {isBangla ? 'থিম (লাইট / ডার্ক)' : 'Appearance'}
                </p>
                <p className="text-xs text-ink-muted">
                  {theme === 'dark'
                    ? isBangla
                      ? 'বর্তমানে ডার্ক মোড চালু আছে।'
                      : 'Dark mode is active.'
                    : isBangla
                      ? 'বর্তমানে লাইট মোড চালু আছে।'
                      : 'Light mode is active.'}
                </p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={toggleTheme}>
              {theme === 'dark'
                ? isBangla
                  ? 'লাইট মোড'
                  : 'Switch to Light'
                : isBangla
                  ? 'ডার্ক মোড'
                  : 'Switch to Dark'}
            </Button>
          </div>

          <div className="pt-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Languages className="h-5 w-5 text-secondary shrink-0" />
              <div>
                <p className="text-sm font-semibold text-ink">
                  {isBangla ? 'প্ল্যাটফর্মের ভাষা' : 'Language'}
                </p>
                <p className="text-xs text-ink-muted">
                  {isBangla ? 'বাংলা (ডিফল্ট) বা ইংরেজি বেছে নিন।' : 'Switch between Bangla (default) and English.'}
                </p>
              </div>
            </div>
            <Button variant="outline" size="sm" onClick={toggleLang}>
              {isBangla ? 'English' : 'বাংলা'}
            </Button>
          </div>
        </Card>

        <Card className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-ink flex items-center gap-2">
              <LogOut className="h-4 w-4 text-secondary" />
              {isBangla ? 'সেশন' : 'Session'}
            </h2>
            <p className="text-xs text-ink-muted">
              {user
                ? isBangla
                  ? `${user.fullName} (@${user.username}) হিসেবে লগইন করা আছেন।`
                  : `Signed in as ${user.fullName} (@${user.username}).`
                : isBangla
                  ? 'লগইন করা নেই।'
                  : 'Not signed in.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={handleLogout}>
              {isBangla ? 'লগআউট করুন' : 'Sign Out'}
            </Button>
            <Button variant="danger" size="sm" onClick={handleLogoutAll}>
              {isBangla ? 'সব ডিভাইস থেকে লগআউট' : 'Log Out From All Devices'}
            </Button>
          </div>
        </Card>

        <Card className="p-6 space-y-3">
          <h2 className="text-sm font-bold text-ink flex items-center gap-2">
            <MonitorSmartphone className="h-4 w-4 text-secondary" />
            {isBangla ? 'সক্রিয় সেশন' : 'Active Sessions'}
          </h2>
          {sessions === null ? (
            <p className="text-xs text-ink-muted">{isBangla ? 'লোড হচ্ছে…' : 'Loading…'}</p>
          ) : sessions.length === 0 ? (
            <p className="text-xs text-ink-muted">
              {isBangla ? 'কোনো সক্রিয় সেশন পাওয়া যায়নি।' : 'No active sessions found.'}
            </p>
          ) : (
            <ul className="divide-y divide-line">
              {sessions.map((session) => (
                <li key={session.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-ink truncate">
                      {session.userAgent || (isBangla ? 'অজানা ডিভাইস' : 'Unknown device')}
                    </p>
                    <p className="text-[11px] text-ink-muted">
                      {session.createdAt
                        ? new Date(session.createdAt).toLocaleString(isBangla ? 'bn-BD' : 'en-GB')
                        : ''}
                      {session.ipAddress ? ` · ${session.ipAddress}` : ''}
                    </p>
                  </div>
                  {session.isCurrent && (
                    <span className="shrink-0 rounded-full bg-primary/10 text-primary dark:text-accent px-2 py-0.5 text-[11px] font-semibold">
                      {isBangla ? 'এই ডিভাইস' : 'This device'}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card className="p-6 border-danger/30 bg-danger/5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-danger flex items-center gap-2">
              <Trash2 className="h-4 w-4" />
              {isBangla ? 'অ্যাকাউন্ট মুছে ফেলার অনুরোধ' : 'Account Deletion Request'}
            </h2>
            <p className="text-xs text-ink-muted">
              {isBangla
                ? 'অ্যাকাউন্ট ডিলিটের কোনো ব্যাকএন্ড এন্ডপয়েন্ট এখনো নেই। ডিলিট করতে অ্যাডমিনের সাথে যোগাযোগ করুন।'
                : 'There is no account-deletion endpoint yet. Contact an admin to delete your account.'}
            </p>
          </div>
          <Button
            variant="danger"
            size="sm"
            onClick={() =>
              toast.info(
                isBangla
                  ? 'অ্যাকাউন্ট ডিলিট এখনো চালু হয়নি — অ্যাডমিনের সাথে যোগাযোগ করুন।'
                  : 'Account deletion is not available yet — contact an admin.'
              )
            }
          >
            {isBangla ? 'অনুরোধ করুন' : 'Request Deletion'}
          </Button>
        </Card>
      </div>
    </>
  );
}
