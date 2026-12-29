import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate } from 'react-router-dom';
import { HardDrive, KeyRound, Languages, LogOut, MonitorSmartphone, Moon, Sun, Trash2, User } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Button } from '@/components/common/Button';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Input } from '@/components/forms/Input';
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
  const clearSession = useAuthStore((s) => s.clearSession);
  const navigate = useNavigate();
  const [sessions, setSessions] = useState(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const hasPassword = user?.authProvider === 'local';

  useEffect(() => {
    let cancelled = false;
    authApi
      .sessions()
      .then((list) => { if (!cancelled) setSessions(list); })
      .catch(() => { if (!cancelled) setSessions([]); });
    return () => { cancelled = true; };
  }, []);


  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
      toast.error(
        isBangla
          ? 'নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে এবং অক্ষর ও সংখ্যা দুটোই থাকতে হবে।'
          : 'New password must be at least 8 characters with a letter and a number.'
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.error(isBangla ? 'দুটি নতুন পাসওয়ার্ড মিলছে না।' : 'New passwords do not match.');
      return;
    }
    setIsChangingPassword(true);
    try {
      await authApi.changePassword(currentPassword, newPassword);
      clearSession();
      toast.success(
        isBangla
          ? 'পাসওয়ার্ড বদলানো হয়েছে। নতুন পাসওয়ার্ড দিয়ে আবার লগইন করুন।'
          : 'Password changed. Sign in again with your new password.'
      );
      navigate(ROUTES.LOGIN, { replace: true });
    } catch (err) {
      toast.error(
        err?.message ||
          (isBangla ? 'পাসওয়ার্ড বদলানো যায়নি।' : 'Could not change the password.')
      );
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (deleteConfirmText !== 'DELETE') {
      toast.error(isBangla ? 'নিশ্চিত করতে DELETE লিখুন।' : 'Type DELETE to confirm.');
      return;
    }
    setIsDeleting(true);
    try {
      await authApi.deleteAccount({ password: deletePassword });
      clearSession();
      toast.success(isBangla ? 'আপনার অ্যাকাউন্ট মুছে ফেলা হয়েছে।' : 'Your account has been deleted.');
      navigate(ROUTES.LOGIN, { replace: true });
    } catch (err) {
      toast.error(
        err?.message ||
          (isBangla ? 'অ্যাকাউন্ট মুছে ফেলা যায়নি।' : 'Could not delete the account.')
      );
    } finally {
      setIsDeleting(false);
      setShowDelete(false);
    }
  };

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

        {hasPassword && (
          <Card className="p-6 space-y-4">
            <h2 className="text-sm font-bold text-ink flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-secondary" />
              {isBangla ? 'পাসওয়ার্ড বদলান' : 'Change Password'}
            </h2>
            <p className="text-xs text-ink-muted">
              {isBangla
                ? 'পাসওয়ার্ড বদলালে সব ডিভাইস থেকে লগআউট হয়ে যাবেন এবং নতুন পাসওয়ার্ড দিয়ে আবার লগইন করতে হবে।'
                : 'Changing your password signs you out on all devices; sign in again with the new password.'}
            </p>
            <form onSubmit={handleChangePassword} className="space-y-3 max-w-md" noValidate>
              <Input
                id="current-password"
                type="password"
                autoComplete="current-password"
                label={isBangla ? 'বর্তমান পাসওয়ার্ড' : 'Current password'}
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
              />
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                label={isBangla ? 'নতুন পাসওয়ার্ড' : 'New password'}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
              />
              <Input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                label={isBangla ? 'নতুন পাসওয়ার্ড আবার লিখুন' : 'Confirm new password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
              />
              <Button type="submit" variant="primary" size="sm" isLoading={isChangingPassword}>
                {isBangla ? 'পাসওয়ার্ড বদলান' : 'Change Password'}
              </Button>
            </form>
          </Card>
        )}

        <Card className="p-6 border-danger/30 bg-danger/5 space-y-4">
          <div className="space-y-1">
            <h2 className="text-sm font-bold text-danger flex items-center gap-2">
              <Trash2 className="h-4 w-4" />
              {isBangla ? 'অ্যাকাউন্ট মুছে ফেলুন' : 'Delete Account'}
            </h2>
            <p className="text-xs text-ink-muted">
              {isBangla
                ? 'অ্যাকাউন্ট মুছে ফেললে আপনার প্রোফাইল, পোস্ট, কমেন্ট, রিভিউ ও মেসেজ সরিয়ে ফেলা হবে এবং সব ডিভাইস থেকে লগআউট হয়ে যাবেন। এই কাজ ফিরিয়ে আনা যাবে না। আপনার নিজের Google Drive-এর ফাইল আপনার কাছেই থাকবে।'
                : 'Deleting your account removes your profile, posts, comments, reviews and messages, and signs you out everywhere. This cannot be undone. Files in your own Google Drive stay yours.'}
            </p>
          </div>
          <div className="space-y-3 max-w-md">
            {hasPassword && (
              <Input
                id="delete-password"
                type="password"
                autoComplete="current-password"
                label={isBangla ? 'আপনার পাসওয়ার্ড' : 'Your password'}
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
              />
            )}
            <Input
              id="delete-confirm"
              label={isBangla ? 'নিশ্চিত করতে DELETE লিখুন' : 'Type DELETE to confirm'}
              value={deleteConfirmText}
              onChange={(e) => setDeleteConfirmText(e.target.value)}
            />
            <Button
              variant="danger"
              size="sm"
              disabled={deleteConfirmText !== 'DELETE' || (hasPassword && !deletePassword)}
              onClick={() => setShowDelete(true)}
            >
              {isBangla ? 'অ্যাকাউন্ট মুছে ফেলুন' : 'Delete My Account'}
            </Button>
          </div>
        </Card>

        <ConfirmDialog
          open={showDelete}
          title={isBangla ? 'অ্যাকাউন্ট মুছে ফেলবেন?' : 'Delete your account?'}
          description={
            isBangla
              ? 'এই কাজ ফিরিয়ে আনা যাবে না। আপনার প্রোফাইল ও কন্টেন্ট সরিয়ে ফেলা হবে।'
              : 'This cannot be undone. Your profile and content will be removed.'
          }
          confirmLabel={isBangla ? 'হ্যাঁ, মুছে ফেলুন' : 'Yes, delete'}
          cancelLabel={isBangla ? 'বাতিল' : 'Cancel'}
          danger
          isLoading={isDeleting}
          onConfirm={handleDeleteAccount}
          onCancel={() => setShowDelete(false)}
        />
      </div>
    </>
  );
}
