import { useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Eye, EyeOff, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { AuthShell } from '@/components/auth/AuthShell';
import { FacebookSignInButton } from '@/components/auth/FacebookSignInButton';
import { GoogleSignInButton } from '@/components/auth/GoogleSignInButton';
import { Input } from '@/components/forms/Input';
import { Button } from '@/components/common/Button';
import { useTranslation } from '@/hooks/useTranslation';
import { getRegisterSchema } from '@/schemas/auth';
import { ROUTES } from '@/constants/routes';
import { useAuthStore } from '@/store/useAuthStore';
import { maybeRedirectToApp } from '@/native/appAuth';

export function RegisterPage() {
  const { isBangla } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const [apiError, setApiError] = useState('');
  const registerAccount = useAuthStore((s) => s.register);
  const googleLogin = useAuthStore((s) => s.googleLogin);
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(useMemo(() => getRegisterSchema(isBangla), [isBangla])),
    defaultValues: {
      fullName: '',
      email: '',
      password: '',
      confirmPassword: '',
      acceptGuidelines: false,
    },
  });

  const handleGoogleCredential = async (credential) => {
    setIsSubmitting(true);
    try {
      const { user, isNewUser } = await googleLogin(credential);
      toast.success(isBangla ? 'স্বাগতম!' : 'Welcome!');
      if (await maybeRedirectToApp()) return;
      navigate(
        isNewUser || !user.onboardingCompleted ? ROUTES.ONBOARDING : ROUTES.FEED,
        { replace: true }
      );
    } catch (error) {
      const msg = error?.message || (isBangla ? 'Google লগইন ব্যর্থ হয়েছে।' : 'Google sign-in failed.');
      setApiError(msg); toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };


  const onSubmit = async (values) => {
    setApiError('');
    setIsSubmitting(true);
    try {
      await registerAccount({
        fullName: values.fullName,
        email: values.email,
        password: values.password,
        acceptGuidelines: values.acceptGuidelines,
      });
      toast.success(isBangla ? 'অ্যাকাউন্ট তৈরি হয়েছে! স্বাগতম।' : 'Account created! Welcome.');
      if (await maybeRedirectToApp()) return;
      navigate(ROUTES.ONBOARDING, { replace: true });
    } catch (error) {
      const msg = error?.status === 409
        ? (isBangla ? 'এই ইমেইল দিয়ে আগে থেকেই অ্যাকাউন্ট আছে। লগইন করুন।' : 'An account with this email already exists. Sign in instead.')
        : error?.message || (isBangla ? 'নিবন্ধন ব্যর্থ হয়েছে।' : 'Registration failed.');
      setApiError(msg); toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'নিবন্ধন — পাঠশালা CBS' : 'Register — Pathshala CBS'}</title>
      </Helmet>

      <AuthShell
        title={isBangla ? 'পাঠশালা CBS-এ যোগ দিন' : 'Join Pathshala CBS'}
        subtitle={
          isBangla
            ? 'সম্পূর্ণ বিনামূল্যে সদস্য হোন — কোনো সাবস্ক্রিপশন ফি নেই।'
            : 'Free forever — no subscriptions or hidden fees.'
        }
        footer={
          <p>
            {isBangla ? 'আগে থেকেই অ্যাকাউন্ট আছে? ' : 'Already have an account? '}
            <Link to={ROUTES.LOGIN} className="font-semibold text-secondary hover:underline">
              {isBangla ? 'লগইন করুন' : 'Sign in'}
            </Link>
          </p>
        }
      >
        <div className="space-y-5">
          <GoogleSignInButton
            label={isBangla ? 'Google দিয়ে নিবন্ধন করুন' : 'Continue with Google'}
            onCredential={handleGoogleCredential}
            isLoading={isSubmitting}
          />
          <FacebookSignInButton
            label={isBangla ? 'Facebook দিয়ে নিবন্ধন করুন' : 'Continue with Facebook'}
            returnTo={location.state?.from || ''}
            onError={(e) => toast.error(e?.message || (isBangla ? 'Facebook লগইন ব্যর্থ হয়েছে।' : 'Facebook sign-in failed.'))}
            isLoading={isSubmitting}
          />

          <div className="rounded-xl bg-success/10 border border-success/25 px-3.5 py-2.5 flex items-center gap-2.5 text-xs text-ink">
            <ShieldCheck className="h-4 w-4 text-success shrink-0" aria-hidden="true" />
            <span>
              {isBangla
                ? 'সর্বোচ্চ নিরাপত্তার জন্য Google বা Facebook দিয়ে নিবন্ধনের পরামর্শ দেওয়া হয়।'
                : 'Google or Facebook sign-in is recommended for fastest and safest onboarding.'}
            </span>
          </div>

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
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
            <Input
              id="reg-name"
              autoComplete="name"
              label={isBangla ? 'পূর্ণ নাম' : 'Full name'}
              placeholder={isBangla ? 'যেমন: রফিকুল ইসলাম' : 'e.g., Rafiqul Islam'}
              error={errors.fullName?.message}
              {...register('fullName')}
            />

            <Input
              id="reg-email"
              type="email"
              autoComplete="email"
              label={isBangla ? 'ইমেইল ঠিকানা' : 'Email address'}
              placeholder="you@example.com"
              error={errors.email?.message}
              {...register('email')}
            />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="reg-password" className="block text-sm font-medium text-ink">
                  {isBangla ? 'পাসওয়ার্ড' : 'Password'}
                </label>
                <div className="relative">
                  <input
                    id="reg-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="••••••••"
                    aria-invalid={Boolean(errors.password)}
                    aria-describedby={errors.password ? 'reg-password-error' : 'reg-password-hint'}
                    className={`w-full h-11 pl-3.5 pr-10 rounded-xl border bg-surface text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 ${errors.password ? 'border-danger focus:ring-danger/25 focus:border-danger' : 'border-line focus:ring-secondary/25 focus:border-secondary'}`}
                    {...register('password')}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? (isBangla ? 'পাসওয়ার্ড লুকান' : 'Hide password') : (isBangla ? 'পাসওয়ার্ড দেখান' : 'Show password')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 inline-flex items-center justify-center rounded-lg text-ink-muted hover:text-ink cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {errors.password ? (
                  <p id="reg-password-error" role="alert" className="text-xs font-medium text-danger">
                    {errors.password.message}
                  </p>
                ) : (
                  <p id="reg-password-hint" className="text-xs text-ink-muted">
                    {isBangla ? 'কমপক্ষে ৮ অক্ষর, ১টি ইংরেজি অক্ষর ও ১টি সংখ্যা।' : 'At least 8 characters, 1 letter and 1 number.'}
                  </p>
                )}
              </div>

              <Input
                id="reg-confirm"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                label={isBangla ? 'পাসওয়ার্ড নিশ্চিত করুন' : 'Confirm password'}
                placeholder="••••••••"
                error={errors.confirmPassword?.message}
                {...register('confirmPassword')}
              />
            </div>

            <div className="space-y-1">
              <label className="flex items-start gap-2.5 text-sm text-ink-muted cursor-pointer">
                <input
                  type="checkbox"
                  className="mt-1 h-4 w-4 rounded border-line accent-primary"
                  {...register('acceptGuidelines')}
                />
                <span>
                  {isBangla ? (
                    <>
                      আমি{' '}
                      <Link to={ROUTES.GUIDELINES} className="text-secondary font-medium hover:underline">
                        কমিউনিটি নীতিমালা
                      </Link>{' '}
                      এবং{' '}
                      <Link to={ROUTES.PRIVACY} className="text-secondary font-medium hover:underline">
                        গোপনীয়তা নীতি
                      </Link>{' '}
                      পড়েছি ও মেনে নিচ্ছি।
                    </>
                  ) : (
                    <>
                      I agree to the{' '}
                      <Link to={ROUTES.GUIDELINES} className="text-secondary font-medium hover:underline">
                        Community Guidelines
                      </Link>{' '}
                      and{' '}
                      <Link to={ROUTES.PRIVACY} className="text-secondary font-medium hover:underline">
                        Privacy Policy
                      </Link>
                      .
                    </>
                  )}
                </span>
              </label>
              {errors.acceptGuidelines && (
                <p role="alert" className="text-xs font-medium text-danger">
                  {errors.acceptGuidelines.message}
                </p>
              )}
            </div>

            <Button type="submit" variant="primary" size="lg" className="w-full" isLoading={isSubmitting}>
              {isBangla ? 'অ্যাকাউন্ট তৈরি করুন' : 'Create Account'}
            </Button>
          </form>

        </div>
      </AuthShell>
    </>
  );
}
