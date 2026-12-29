import { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { cn } from '@/utils/cn';
import { env } from '@/config/env';
import { useTranslation } from '@/hooks/useTranslation';
import { useUiStore } from '@/store/useUiStore';
import { Capacitor } from '@capacitor/core';
import { toast } from 'sonner';
import { startAppBrowserLogin } from '@/native/appAuth';

let gisScriptPromise = null;

function loadGisScript() {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!gisScriptPromise) {
    gisScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => {
        gisScriptPromise = null;
        reject(new Error('Google Identity Services failed to load'));
      };
      document.head.appendChild(script);
    });
  }
  return gisScriptPromise;
}

/**
 * Google Identity Services sign-in (Phase 12).
 * Renders the official GIS button; the returned credential (ID token)
 * is handed to onCredential, which POSTs it to /api/v1/auth/google.
 * Without VITE_GOOGLE_CLIENT_ID the button is disabled with an honest
 * note instead of pretending to work.
 */
export function GoogleSignInButton({
  label,
  onCredential,
  onClick,
  isLoading = false,
  disabled = false,
  className,
}) {
  const { isBangla } = useTranslation();
  const theme = useUiStore((st) => st.theme);
  const containerRef = useRef(null);
  const callbackRef = useRef(onCredential);
  const cleanupRef = useRef(null);
  callbackRef.current = onCredential;
  const [gisReady, setGisReady] = useState(false);
  const [gisError, setGisError] = useState(false);
  const clientId = env.googleClientId;

  useEffect(() => {
    if (Capacitor.isNativePlatform()) return undefined; // GIS cannot run in a WebView
    if (!clientId || !containerRef.current) return undefined;
    let cancelled = false;
    loadGisScript()
      .then(() => {
        if (cancelled || !containerRef.current) return;
        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => {
            if (response?.credential) callbackRef.current?.(response.credential);
          },
        });
        const render = () => {
          if (!containerRef.current) return;
          containerRef.current.innerHTML = '';
          window.google.accounts.id.renderButton(containerRef.current, {
            theme: theme === 'dark' ? 'filled_black' : 'outline',
            size: 'large',
            shape: 'rectangular',
            width: Math.min(containerRef.current.offsetWidth || 320, 400),
            text: 'continue_with',
            locale: isBangla ? 'bn' : 'en',
          });
        };
        render();
        setGisReady(true);
        let lastWidth = containerRef.current.offsetWidth;
        const ro = new ResizeObserver(() => {
          const w = containerRef.current?.offsetWidth || 0;
          if (Math.abs(w - lastWidth) > 8) { lastWidth = w; render(); }
        });
        ro.observe(containerRef.current);
        cleanupRef.current = () => ro.disconnect();
      })
      .catch(() => {
        if (!cancelled) setGisError(true);
      });
    return () => {
      cancelled = true;
      cleanupRef.current?.();
    };
  }, [clientId, isBangla, theme]);

  // Android app: Google blocks OAuth in embedded WebViews, so sign in
  // in the phone's real browser and return via deep link (appAuth.js).
  if (Capacitor.isNativePlatform()) {
    return (
      <div className={cn('space-y-2 w-full max-w-[400px] mx-auto', className)}>
        <button
          type="button"
          disabled={disabled || isLoading}
          onClick={async () => {
            try {
              await startAppBrowserLogin();
            } catch {
              toast.error(isBangla ? 'ব্রাউজার খোলা যায়নি — ইমেইল দিয়ে লগইন করুন।' : 'Could not open the browser — use email sign-in.');
            }
          }}
          className="w-full h-11 px-4 rounded-xl border border-line bg-surface text-ink text-sm font-semibold inline-flex items-center justify-center gap-3 hover:bg-surface-muted transition-colors cursor-pointer disabled:opacity-60"
        >
          <GoogleMark />
          <span>{label}</span>
        </button>
      </div>
    );
  }

  if (!clientId) {
    return (
      <div className={cn('space-y-2 w-full max-w-[400px] mx-auto', className)}>
        <button
          type="button"
          disabled
          aria-disabled="true"
          className="w-full h-11 px-4 rounded-xl border border-line bg-surface-muted text-ink-muted text-sm font-semibold inline-flex items-center justify-center gap-3 opacity-60 cursor-not-allowed"
        >
          <GoogleMark />
          <span>{label}</span>
        </button>
        <p className="text-xs text-ink-muted text-center">
          {isBangla
            ? 'Google সাইন-ইন এখনো চালু হয়নি। Facebook বা ইমেইল দিয়ে লগইন করুন।'
            : 'Google sign-in is not available yet. Use Facebook or email sign-in.'}
        </p>
      </div>
    );
  }

  return (
    <div className={cn('space-y-2 w-full max-w-[400px] mx-auto', className)}>
      <div
        ref={containerRef}
        className={cn(
          'w-full min-h-11 flex items-center justify-center [&>div]:w-full',
          (disabled || isLoading) && 'pointer-events-none opacity-60'
        )}
        aria-label={label}
      />
      {!gisReady && !gisError && (
        <p className="text-xs text-ink-muted text-center inline-flex items-center gap-1.5 justify-center w-full">
          <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          {isBangla ? 'Google সাইন-ইন লোড হচ্ছে…' : 'Loading Google sign-in…'}
        </p>
      )}
      {gisError && (
        <button
          type="button"
          onClick={() => { if (onClick) onClick(); else window.location.reload(); }}
          className="w-full text-xs font-semibold text-secondary hover:underline cursor-pointer"
        >
          {isBangla
            ? 'Google সাইন-ইন লোড করা যায়নি — ইমেইল দিয়ে লগইন করুন।'
            : 'Google sign-in could not load — use email sign-in.'}
        </button>
      )}
    </div>
  );
}

function GoogleMark() {
  return (
    <svg className="h-5 w-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.52 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.83Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.94-2.9l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.28v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.29 14.3a7.2 7.2 0 0 1 0-4.6V6.6H1.28a12 12 0 0 0 0 10.8l4.01-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.6 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.6l4.01 3.1c.94-2.84 3.59-4.95 6.71-4.95Z"
      />
    </svg>
  );
}
