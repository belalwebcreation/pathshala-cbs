import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/utils/cn';
import { env } from '@/config/env';
import { useTranslation } from '@/hooks/useTranslation';
import { startFacebookLogin } from './facebookOAuth';

/**
 * Facebook Login via the OAuth dialog redirect flow: clicking sends the
 * page to facebook.com/v21.0/dialog/oauth, which redirects back to
 * /auth/facebook/callback with a code the backend exchanges server-side.
 * (The old JS SDK popup could drop users on facebook.com/home.php.)
 * Without VITE_FACEBOOK_APP_ID the button is disabled with an honest note.
 */
export function FacebookSignInButton({ label, returnTo = '', onError, isLoading = false, disabled = false, className }) {
  const { isBangla } = useTranslation();
  const [busy, setBusy] = useState(false);
  const appId = env.facebookAppId;

  if (!appId) {
    return (
      <div className={cn('space-y-2', className)}>
        <button
          type="button"
          disabled
          aria-disabled="true"
          className="w-full h-11 px-4 rounded-xl bg-[#1877F2] text-white text-sm font-semibold inline-flex items-center justify-center gap-3 opacity-50 cursor-not-allowed"
        >
          <FacebookMark />
          <span>{label}</span>
        </button>
        <p className="text-xs text-ink-muted text-center">
          {isBangla
            ? 'Facebook লগইন এখনো কনফিগার করা হয়নি (VITE_FACEBOOK_APP_ID সেট করা নেই)। Google বা ইমেইল দিয়ে লগইন করুন।'
            : 'Facebook sign-in is not configured yet (VITE_FACEBOOK_APP_ID is not set). Use Google or email sign-in.'}
        </p>
      </div>
    );
  }

  const handleClick = () => {
    setBusy(true);
    try {
      startFacebookLogin({ returnTo });
    } catch (error) {
      setBusy(false);
      onError?.(error);
    }
  };

  const loading = busy || isLoading;
  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled || loading}
      className={cn(
        'w-full h-11 px-4 rounded-xl bg-[#1877F2] hover:bg-[#166FE5] text-white text-sm font-semibold inline-flex items-center justify-center gap-3 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed',
        className
      )}
    >
      {loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <FacebookMark />}
      <span>{label}</span>
    </button>
  );
}

function FacebookMark() {
  return (
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M13.5 21v-7h2.4l.4-3h-2.8V9.1c0-.9.3-1.5 1.6-1.5h1.3V4.9c-.3 0-1.1-.1-2.1-.1-2.1 0-3.6 1.3-3.6 3.7V11H8.3v3h2.4v7h2.8Z" />
    </svg>
  );
}
