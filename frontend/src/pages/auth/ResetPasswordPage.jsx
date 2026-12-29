import { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import { AuthShell } from '@/components/auth/AuthShell';
import { Input } from '@/components/forms/Input';
import { Button } from '@/components/common/Button';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';
import { authApi } from '@/services/api';

/**
 * Landing page for the emailed password-reset link
 * (/reset-password?token=...). The token is single-use and expires
 * after 60 minutes server-side; success revokes all sessions.
 */
export function ResetPasswordPage() {
  const { isBangla } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState('');

  const onSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      setError(
        isBangla
          ? 'পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে এবং অক্ষর ও সংখ্যা দুটোই থাকতে হবে।'
          : 'Password must be at least 8 characters with a letter and a number.'
      );
      return;
    }
    if (password !== confirm) {
      setError(isBangla ? 'দুটি পাসওয়ার্ড মিলছে না।' : 'Passwords do not match.');
      return;
    }
    setIsSubmitting(true);
    try {
      await authApi.resetPassword(token, password);
      toast.success(
        isBangla
          ? 'পাসওয়ার্ড রিসেট হয়েছে। নতুন পাসওয়ার্ড দিয়ে লগইন করুন।'
          : 'Password reset. Sign in with your new password.'
      );
      navigate(ROUTES.LOGIN, { replace: true });
    } catch (err) {
      setError(
        err?.message ||
          (isBangla
            ? 'রিসেট লিংকটি অবৈধ বা মেয়াদ শেষ। আবার অনুরোধ করুন।'
            : 'This reset link is invalid or has expired. Request a new one.')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'পাসওয়ার্ড রিসেট — পাঠশালা CBS' : 'Reset Password — Pathshala CBS'}</title>
      </Helmet>
      <AuthShell
        title={isBangla ? 'নতুন পাসওয়ার্ড সেট করুন' : 'Set a new password'}
        subtitle={
          isBangla
            ? 'রিসেট লিংকটি একবারই ব্যবহার করা যায় এবং ৬০ মিনিটে মেয়াদ শেষ হয়।'
            : 'This reset link can be used once and expires after 60 minutes.'
        }
        footer={
          <Link
            to={ROUTES.LOGIN}
            className="inline-flex items-center gap-1.5 font-semibold text-secondary hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            {isBangla ? 'লগইনে ফিরে যান' : 'Back to sign in'}
          </Link>
        }
      >
        {!token ? (
          <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm font-medium text-danger">
            {isBangla
              ? 'রিসেট লিংকটি অসম্পূর্ণ। ইমেইলের লিংকটি আবার খুলুন, অথবা লগইন পেজ থেকে নতুন লিংক অনুরোধ করুন।'
              : 'This reset link is incomplete. Open the link from your email again, or request a new one from the sign-in page.'}
          </div>
        ) : (
          <form onSubmit={onSubmit} className="space-y-4" noValidate>
            {error && (
              <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm font-medium text-danger">
                {error}
              </div>
            )}
            <Input
              id="reset-password"
              type="password"
              autoComplete="new-password"
              label={isBangla ? 'নতুন পাসওয়ার্ড' : 'New password'}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <Input
              id="reset-confirm"
              type="password"
              autoComplete="new-password"
              label={isBangla ? 'পাসওয়ার্ড আবার লিখুন' : 'Confirm new password'}
              placeholder="••••••••"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
            <Button type="submit" variant="primary" size="lg" className="w-full" isLoading={isSubmitting}>
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              {isBangla ? 'পাসওয়ার্ড রিসেট করুন' : 'Reset Password'}
            </Button>
          </form>
        )}
      </AuthShell>
    </>
  );
}
