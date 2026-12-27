import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/utils/cn';
import { env } from '@/config/env';
import { useTranslation } from '@/hooks/useTranslation';

let fbSdkPromise = null;

function loadFbSdk(appId) {
  if (window.FB) return Promise.resolve();
  if (!fbSdkPromise) {
    fbSdkPromise = new Promise((resolve, reject) => {
      window.fbAsyncInit = () => {
        window.FB.init({ appId, cookie: false, xfbml: false, version: 'v21.0' });
        resolve();
      };
      const script = document.createElement('script');
      script.src = 'https://connect.facebook.net/en_US/sdk.js';
      script.async = true;
      script.defer = true;
      script.crossOrigin = 'anonymous';
      script.onerror = () => {
        fbSdkPromise = null;
        reject(new Error('Facebook SDK failed to load'));
      };
      document.head.appendChild(script);
    });
  }
  return fbSdkPromise;
}

/**
 * Facebook Login via the official JS SDK. FB.login returns a user access
 * token which onAccessToken POSTs to /api/v1/auth/facebook; the backend
 * verifies it with Graph API debug_token + /me before issuing a session.
 * Without VITE_FACEBOOK_APP_ID the button is disabled with an honest note.
 */
export function FacebookSignInButton({ label, onAccessToken, onError, isLoading = false, disabled = false, className }) {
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

  const handleClick = async () => {
    setBusy(true);
    try {
      await loadFbSdk(appId);
      const response = await new Promise((resolve) => {
        window.FB.login(resolve, { scope: 'public_profile,email' });
      });
      const token = response?.authResponse?.accessToken;
      if (!token) {
        onError?.(
          new Error(
            isBangla
              ? 'Facebook লগইন বাতিল হয়েছে বা অনুমতি পাওয়া যায়নি।'
              : 'Facebook sign-in was cancelled or not authorized.'
          )
        );
        return;
      }
      await onAccessToken?.(token);
    } catch (error) {
      onError?.(error);
    } finally {
      setBusy(false);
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
