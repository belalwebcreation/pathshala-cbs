import { useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Eye, EyeOff, KeyRound } from 'lucide-react';
import { toast } from 'sonner';
import { AuthShell } from '@/components/auth/AuthShell';
import { FacebookSignInButton } from '@/components/auth/FacebookSignInButton';
import { GoogleSignInButton } from '@/components/auth/GoogleSignInButton';
import { Input } from '@/components/forms/Input';
import { Button } from '@/components/common/Button';
import { useTranslation } from '@/hooks/useTranslation';
import { getLoginSchema } from '@/schemas/auth';
import { ROUTES } from '@/constants/routes';
import { useAuthStore } from '@/store/useAuthStore';
import { authApi } from '@/services/api';
import { maybeRedirectToApp } from '@/native/appAuth';

export function LoginPage() {
  const { isBangla } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const login = useAuthStore((s) => s.login);
  const googleLogin = useAuthStore((s) => s.googleLogin);
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [mode, setMode] = useState('login'); // 'login' | 'forgot'
  const [apiError, setApiError] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotSent, setForgotSent] = useState(false);
  const [forgotMailUnavailable, setForgotMailUnavailable] = useState(false);

  const goAfterAuth = async (user, isNewUser = false) => {
    // Sign-in started from the Android app: hand the session back to it.
    if (await maybeRedirectToApp()) return;
    if (isNewUser || !user.onboardingCompleted) {
      navigate(ROUTES.ONBOARDING, { replace: true });
    } else {
      navigate(location.state?.from || ROUTES.FEED, { replace: true });
    }
  };

  const loginForm = useForm({
    resolver: zodResolver(useMemo(() => getLoginSchema(isBangla), [isBangla])),
    defaultValues: { email: '', password: '' },
  });

  const handleGoogleCredential = async (credential) => {
    setIsSubmitting(true);
    try {
      const { user, isNewUser } = await googleLogin(credential);
      toast.success(isBangla ? 'স্বাগতম!' : 'Welcome!');
      await goAfterAuth(user, isNewUser);
    } catch (error) {
      const msg = error?.message || (isBangla ? 'Google লগইন ব্যর্থ হয়েছে।' : 'Google sign-in failed.');
      setApiError(msg); toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };


  const onLoginSubmit = async (values) => {
    setApiError('');
    setIsSubmitting(true);
    try {
      const user = await login(values);
      toast.success(isBangla ? 'স্বাগতম!' : 'Welcome back!');
      await goAfterAuth(user);
    } catch (error) {
      const msg = error?.status === 401
        ? (isBangla ? 'ইমেইল বা পাসওয়ার্ড সঠিক নয়।' : 'Invalid email or password.')
        : error?.message || (isBangla ? 'লগইন ব্যর্থ হয়েছে।' : 'Sign-in failed.');
      setApiError(msg); toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'লগইন — পাঠশালা CBS' : 'Sign In — Pathshala CBS'}</title>
      </Helmet>

      <AuthShell
        title={
          mode === 'forgot'
            ? isBangla
              ? 'পাসওয়ার্ড পুনরুদ্ধার'
              : 'Reset Password'
            : isBangla
              ? 'স্বাগতম! লগইন করুন'
              : 'Welcome back! Sign in'
        }
        subtitle={
          mode === 'forgot'
            ? isBangla
              ? 'আপনার ইমেইল দিন — অ্যাকাউন্ট থাকলে রিসেট লিংক পাঠানো হবে।'
              : 'Enter your email — if an account exists, a reset link will be sent.'
            : isBangla
              ? 'আপনার Google বা Facebook অ্যাকাউন্ট দিয়ে দ্রুত ও নিরাপদে প্রবেশ করুন।'
              : 'Sign in securely with your Google or Facebook account, or registered email.'
        }
        footer={
          mode === 'forgot' ? (
            <button
              type="button"
              onClick={() => setMode('login')}
              className="inline-flex items-center gap-1.5 font-semibold text-secondary hover:underline cursor-pointer"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              {isBangla ? 'লগইনে ফিরে যান' : 'Back to sign in'}
            </button>
          ) : (
            <p>
              {isBangla ? 'এখনো সদস্য হননি? ' : 'New to Pathshala CBS? '}
              <Link to={ROUTES.REGISTER} className="font-semibold text-secondary hover:underline">
                {isBangla ? 'বিনামূল্যে যোগ দিন' : 'Create a free account'}
              </Link>
            </p>
          )
        }
      >
        {mode === 'login' ? (
          <div className="space-y-5">
            <GoogleSignInButton
              label={isBangla ? 'Google দিয়ে এগিয়ে যান' : 'Continue with Google'}
              onCredential={handleGoogleCredential}
              isLoading={isSubmitting}
            />
            <FacebookSignInButton
              label={isBangla ? 'Facebook দিয়ে এগিয়ে যান' : 'Continue with Facebook'}
              returnTo={location.state?.from || ''}
              onError={(e) => toast.error(e?.message || (isBangla ? 'Facebook লগইন ব্যর্থ হয়েছে।' : 'Facebook sign-in failed.'))}
              isLoading={isSubmitting}
            />

            <div className="relative flex items-center">
              <div className="flex-1 border-t border-line" />
              <span className="px-3 text-xs font-medium text-ink-muted uppercase">
                {isBangla ? 'অথবা ইমেইল দিয়ে' : 'or with email'}
              </span>
              <div className="flex-1 border-t border-line" />
            </div>

            {apiError && (
              <div role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-sm font-medium text-danger">{apiError}</div>
            )}
            <form onSubmit={loginForm.handleSubmit(onLoginSubmit)} className="space-y-4" noValidate>
              <Input
                id="login-email"
                type="email"
                autoComplete="email"
                label={isBangla ? 'ইমেইল ঠিকানা' : 'Email address'}
                placeholder="you@example.com"
                error={loginForm.formState.errors.email?.message}
                {...loginForm.register('email')}
              />

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="login-password" className="block text-sm font-medium text-ink">
                    {isBangla ? 'পাসওয়ার্ড' : 'Password'}
                  </label>
                  <button
                    type="button"
                    onClick={() => { setForgotSent(false); setForgotMailUnavailable(false); setMode('forgot'); }}
                    className="text-xs font-semibold text-secondary hover:underline cursor-pointer"
                  >
                    {isBangla ? 'পাসওয়ার্ড ভুলে গেছেন?' : 'Forgot password?'}
                  </button>
                </div>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    placeholder="••••••••"
                    aria-invalid={Boolean(loginForm.formState.errors.password)}
                    aria-describedby={loginForm.formState.errors.password ? 'login-password-error' : undefined}
                    className={`w-full h-11 pl-3.5 pr-11 rounded-xl border bg-surface text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 ${loginForm.formState.errors.password ? 'border-danger focus:ring-danger/25 focus:border-danger' : 'border-line focus:ring-secondary/25 focus:border-secondary'}`}
                    {...loginForm.register('password')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? (isBangla ? 'পাসওয়ার্ড লুকান' : 'Hide password') : (isBangla ? 'পাসওয়ার্ড দেখান' : 'Show password')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 h-8 w-8 inline-flex items-center justify-center rounded-lg text-ink-muted hover:text-ink cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {loginForm.formState.errors.password && (
                  <p id="login-password-error" role="alert" className="text-xs font-medium text-danger">
                    {loginForm.formState.errors.password.message}
                  </p>
                )}
              </div>

              <Button type="submit" variant="primary" size="lg" className="w-full" isLoading={isSubmitting}>
                {isBangla ? 'লগইন করুন' : 'Sign In'}
              </Button>
            </form>

          </div>
        ) : forgotSent ? (
          <div className="space-y-4">
            <div role="note" className="rounded-xl border border-line bg-surface-muted px-4 py-3 text-sm text-ink">
              {forgotMailUnavailable
                ? isBangla
                  ? 'দুঃখিত — এই মুহূর্তে ইমেইল পাঠানোর ব্যবস্থা (SMTP) চালু নেই, তাই রিসেট লিংক পাঠানো যায়নি। Google/Facebook দিয়ে লগইন করুন, অথবা অ্যাডমিনের সঙ্গে যোগাযোগ করুন।'
                  : 'Sorry — email sending (SMTP) is not configured right now, so no reset link could be sent. Sign in with Google/Facebook instead, or contact the admin.'
                : isBangla
                  ? 'ওই ইমেইলে অ্যাকাউন্ট থাকলে পাসওয়ার্ড রিসেটের লিংক পাঠানো হয়েছে। ইনবক্স (ও স্প্যাম ফোল্ডার) দেখুন — লিংকটি ৬০ মিনিটের জন্য বৈধ।'
                  : 'If an account with that email exists, a password reset link has been sent. Check your inbox (and spam folder) — the link is valid for 60 minutes.'}
            </div>
            <Button type="button" variant="primary" size="lg" className="w-full" onClick={() => setMode('login')}>
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              {isBangla ? 'লগইনে ফিরে যান' : 'Back to sign in'}
            </Button>
          </div>
        ) : (
          <form
            className="space-y-4"
            noValidate
            onSubmit={async (e) => {
              e.preventDefault();
              if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(forgotEmail.trim())) {
                toast.error(isBangla ? 'সঠিক ইমেইল ঠিকানা দিন।' : 'Enter a valid email address.');
                return;
              }
              setIsSubmitting(true);
              try {
                const result = await authApi.forgotPassword(forgotEmail.trim());
                // Honest state: backend reports mailConfigured:false
                // when SMTP is unset — never claim a link was sent.
                setForgotMailUnavailable(
                  result?.mailConfigured === false ||
                    result?.data?.mailConfigured === false
                );
                setForgotSent(true);
              } catch (err) {
                if (err?.mailConfigured === false) {
                  setForgotMailUnavailable(true);
                  setForgotSent(true);
                  return;
                }
                toast.error(err?.message || (isBangla ? 'অনুরোধ পাঠানো যায়নি।' : 'Could not send the request.'));
              } finally {
                setIsSubmitting(false);
              }
            }}
          >
            <Input
              id="forgot-email"
              type="email"
              autoComplete="email"
              label={isBangla ? 'ইমেইল ঠিকানা' : 'Email address'}
              placeholder="you@example.com"
              value={forgotEmail}
              onChange={(e) => setForgotEmail(e.target.value)}
            />
            <Button type="submit" variant="primary" size="lg" className="w-full" isLoading={isSubmitting}>
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              {isBangla ? 'রিসেট লিংক পাঠান' : 'Send Reset Link'}
            </Button>
          </form>
        )}
      </AuthShell>
    </>
  );
}
