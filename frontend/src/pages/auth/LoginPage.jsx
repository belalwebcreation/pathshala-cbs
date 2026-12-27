import { useState } from 'react';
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
import { forgotPasswordSchema, loginSchema } from '@/schemas/auth';
import { ROUTES } from '@/constants/routes';
import { useAuthStore } from '@/store/useAuthStore';

export function LoginPage() {
  const { isBangla } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const login = useAuthStore((s) => s.login);
  const googleLogin = useAuthStore((s) => s.googleLogin);
  const facebookLogin = useAuthStore((s) => s.facebookLogin);
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [mode, setMode] = useState('login'); // 'login' | 'forgot'

  const goAfterAuth = (user, isNewUser = false) => {
    if (isNewUser || !user.onboardingCompleted) {
      navigate(ROUTES.ONBOARDING, { replace: true });
    } else {
      navigate(location.state?.from || ROUTES.FEED, { replace: true });
    }
  };

  const loginForm = useForm({
    resolver: zodResolver(loginSchema),
    defaultValues: { email: '', password: '' },
  });

  const forgotForm = useForm({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });

  const handleGoogleCredential = async (credential) => {
    setIsSubmitting(true);
    try {
      const { user, isNewUser } = await googleLogin(credential);
      toast.success(isBangla ? 'স্বাগতম!' : 'Welcome!');
      goAfterAuth(user, isNewUser);
    } catch (error) {
      toast.error(error?.message || (isBangla ? 'Google লগইন ব্যর্থ হয়েছে।' : 'Google sign-in failed.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFacebookToken = async (accessToken) => {
    setIsSubmitting(true);
    try {
      const { user, isNewUser } = await facebookLogin(accessToken);
      toast.success(isBangla ? 'স্বাগতম!' : 'Welcome!');
      goAfterAuth(user, isNewUser);
    } catch (error) {
      toast.error(error?.message || (isBangla ? 'Facebook লগইন ব্যর্থ হয়েছে।' : 'Facebook sign-in failed.'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const onLoginSubmit = async (values) => {
    setIsSubmitting(true);
    try {
      const user = await login(values);
      toast.success(isBangla ? 'স্বাগতম!' : 'Welcome back!');
      goAfterAuth(user);
    } catch (error) {
      toast.error(
        error?.status === 401
          ? isBangla
            ? 'ইমেইল বা পাসওয়ার্ড সঠিক নয়।'
            : 'Invalid email or password.'
          : error?.message || (isBangla ? 'লগইন ব্যর্থ হয়েছে।' : 'Sign-in failed.')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const onForgotSubmit = () => {
    // No password-reset endpoint exists in the backend yet — say so honestly.
    toast.info(
      isBangla
        ? 'পাসওয়ার্ড রিসেট এখনো চালু হয়নি। Google দিয়ে লগইন করুন অথবা অ্যাডমিনের সাথে যোগাযোগ করুন।'
        : 'Password reset is not available yet. Sign in with Google or contact an admin.'
    );
    setMode('login');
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
              ? 'আপনার নিবন্ধিত ইমেইল দিন, রিসেট নির্দেশনা পাঠানো হবে।'
              : 'Enter your registered email to receive password reset instructions.'
            : isBangla
              ? 'আপনার Google অ্যাকাউন্ট দিয়ে দ্রুত ও নিরাপদে প্রবেশ করুন।'
              : 'Sign in securely with your Google account or registered email.'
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
              onAccessToken={handleFacebookToken}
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
                    onClick={() => setMode('forgot')}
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
                    className="w-full h-11 pl-3.5 pr-11 rounded-xl border border-line bg-surface text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-secondary/25 focus:border-secondary"
                    {...loginForm.register('password')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 h-8 w-8 inline-flex items-center justify-center rounded-lg text-ink-muted hover:text-ink cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {loginForm.formState.errors.password && (
                  <p role="alert" className="text-xs font-medium text-danger">
                    {loginForm.formState.errors.password.message}
                  </p>
                )}
              </div>

              <Button type="submit" variant="primary" size="lg" className="w-full" isLoading={isSubmitting}>
                {isBangla ? 'লগইন করুন' : 'Sign In'}
              </Button>
            </form>

          </div>
        ) : (
          <form onSubmit={forgotForm.handleSubmit(onForgotSubmit)} className="space-y-4" noValidate>
            <Input
              id="forgot-email"
              type="email"
              autoComplete="email"
              label={isBangla ? 'নিবন্ধিত ইমেইল' : 'Registered email'}
              placeholder="you@example.com"
              error={forgotForm.formState.errors.email?.message}
              {...forgotForm.register('email')}
            />
            <Button type="submit" variant="primary" size="lg" className="w-full">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              {isBangla ? 'রিসেট লিংক পাঠান' : 'Send Reset Link'}
            </Button>
          </form>
        )}
      </AuthShell>
    </>
  );
}
