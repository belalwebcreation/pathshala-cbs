import { useEffect, useRef } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { toast } from 'sonner';
import { AuthShell } from '@/components/auth/AuthShell';
import {
  consumeFacebookOAuthAttempt,
  facebookRedirectUri,
  safeReturnTo,
} from '@/components/auth/facebookOAuth';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';
import { useAuthStore } from '@/store/useAuthStore';
import { maybeRedirectToApp } from '@/native/appAuth';

/**
 * Landing page for the Facebook OAuth dialog redirect:
 * /auth/facebook/callback?code=...&state=...
 * Verifies state against the attempt saved before redirecting, exchanges
 * the code via the backend (app secret stays server-side), then enters the
 * app. Any failure returns to /login with an honest message — the code is
 * single-use, so it is never retried.
 */
export function FacebookCallbackPage() {
  const { isBangla } = useTranslation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const facebookCodeLogin = useAuthStore((s) => s.facebookCodeLogin);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return; // StrictMode double-effect: code is single-use
    startedRef.current = true;

    const fail = (message) => {
      toast.error(message);
      navigate(ROUTES.LOGIN, { replace: true });
    };

    const attempt = consumeFacebookOAuthAttempt();
    const code = searchParams.get('code');
    const state = searchParams.get('state');
    const fbError = searchParams.get('error');

    if (fbError || !code) {
      fail(
        isBangla
          ? 'Facebook লগইন বাতিল হয়েছে বা অনুমতি পাওয়া যায়নি।'
          : 'Facebook sign-in was cancelled or not authorized.'
      );
      return;
    }
    if (!attempt || !state || state !== attempt.state) {
      fail(
        isBangla
          ? 'Facebook লগইনের নিরাপত্তা যাচাই ব্যর্থ হয়েছে। আবার চেষ্টা করুন।'
          : 'Facebook sign-in security check failed. Please try again.'
      );
      return;
    }

    (async () => {
      try {
        const { user, isNewUser } = await facebookCodeLogin(code, facebookRedirectUri());
        toast.success(isBangla ? 'স্বাগতম!' : 'Welcome!');
        if (await maybeRedirectToApp()) return;
        const returnTo = safeReturnTo(attempt.returnTo);
        navigate(
          isNewUser || !user.onboardingCompleted ? ROUTES.ONBOARDING : returnTo || ROUTES.FEED,
          { replace: true }
        );
      } catch (error) {
        fail(error?.message || (isBangla ? 'Facebook লগইন ব্যর্থ হয়েছে।' : 'Facebook sign-in failed.'));
      }
    })();
    // Runs once on mount by design (single-use code).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'Facebook লগইন — পাঠশালা CBS' : 'Facebook Sign In — Pathshala CBS'}</title>
      </Helmet>
      <AuthShell
        title={isBangla ? 'Facebook দিয়ে লগইন হচ্ছে…' : 'Signing in with Facebook…'}
        subtitle={
          isBangla
            ? 'এক মুহূর্ত অপেক্ষা করুন, আপনার অ্যাকাউন্ট যাচাই করা হচ্ছে।'
            : 'Please wait a moment while we verify your account.'
        }
      >
        <div className="flex items-center justify-center py-8" role="status" aria-live="polite">
          <Loader2 className="h-8 w-8 animate-spin text-[#1877F2]" aria-hidden="true" />
        </div>
      </AuthShell>
    </>
  );
}
