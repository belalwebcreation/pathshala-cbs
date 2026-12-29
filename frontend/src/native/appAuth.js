import { Capacitor } from '@capacitor/core';
import { authApi } from '@/services/api';

/**
 * Android app sign-in handoff.
 *
 * Google blocks OAuth inside embedded WebViews (the GIS button opens a
 * popup that never completes — login appears stuck). Industry-standard
 * fix: sign in in the phone's real browser (Chrome Custom Tab), then
 * hand the session back to the app through a deep link.
 *
 * Security (PKCE-style): the app generates a verifier that never leaves
 * the phone and sends only its SHA-256 challenge to the website. After
 * the member signs in on the website, it mints a one-time, 2-minute
 * code bound to that challenge and deep-links it back. The app exchanges
 * code + verifier for a session, so an intercepted deep link is useless
 * to any other app.
 */

const APP_SCHEME = 'com.belalwebcreation.pathshalacbs';
const VERIFIER_KEY = 'pathshala_app_auth_verifier';
const CHALLENGE_KEY = 'pathshala_app_auth_challenge';
const SITE_URL = 'https://pathshala-cbs.pages.dev';

function base64Url(bytes) {
  let binary = '';
  bytes.forEach((b) => { binary += String.fromCharCode(b); });
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256Base64Url(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return base64Url(new Uint8Array(digest));
}

/** Native only: open the website login in the system browser. */
export async function startAppBrowserLogin() {
  const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
  const challenge = await sha256Base64Url(verifier);
  localStorage.setItem(VERIFIER_KEY, verifier);
  try {
    const { Browser } = await import('@capacitor/browser');
    await Browser.open({
      url: `${SITE_URL}/login?app_auth=1&challenge=${encodeURIComponent(challenge)}`,
      presentationStyle: 'fullscreen',
    });
  } catch {
    // Older app shell without the Browser plugin: navigating to the
    // external API host makes Capacitor open the system browser, and
    // the API redirects to the website login from there.
    window.location.href =
      `https://pathshala-cbs-api.onrender.com/api/v1/auth/app-login?challenge=${encodeURIComponent(challenge)}`;
  }
}

/**
 * Native only: handle `com.belalwebcreation.pathshalacbs://auth?code=…`
 * Returns true when the URL was an app-auth deep link.
 */
export async function handleAppAuthUrl(url) {
  if (!url || !url.startsWith(`${APP_SCHEME}://auth`)) return false;
  try {
    const code = new URL(url).searchParams.get('code');
    const verifier = localStorage.getItem(VERIFIER_KEY);
    if (!code || !verifier) return true;
    const { user } = await authApi.exchangeAppCode(code, verifier);
    localStorage.removeItem(VERIFIER_KEY);
    try {
      const { Browser } = await import('@capacitor/browser');
      await Browser.close();
    } catch { /* browser may already be closed */ }
    // Full reload so the auth store picks up the fresh session cleanly.
    window.location.replace(user?.onboardingCompleted ? '/feed' : '/onboarding');
  } catch {
    localStorage.removeItem(VERIFIER_KEY);
    window.location.replace('/login');
  }
  return true;
}

/* ---------------- Website side (real browser) ---------------- */

/** Remember the app challenge when the login page is opened from the app. */
export function captureAppAuthChallenge() {
  try {
    const params = new URLSearchParams(window.location.search);
    const challenge = params.get('challenge');
    if (params.get('app_auth') === '1' && challenge && !Capacitor.isNativePlatform()) {
      sessionStorage.setItem(CHALLENGE_KEY, challenge);
    }
  } catch { /* storage unavailable: normal web login still works */ }
}

export function hasPendingAppAuth() {
  try {
    return Boolean(sessionStorage.getItem(CHALLENGE_KEY)) && !Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

/**
 * After a successful website sign-in that was started from the app,
 * mint the one-time code and deep-link back into the app.
 * Returns true when redirecting to the app.
 */
export async function maybeRedirectToApp() {
  let challenge = null;
  try {
    challenge = sessionStorage.getItem(CHALLENGE_KEY);
  } catch { /* ignore */ }
  if (!challenge || Capacitor.isNativePlatform()) return false;
  try {
    const { code } = await authApi.createAppCode(challenge);
    sessionStorage.removeItem(CHALLENGE_KEY);
    window.location.href = `${APP_SCHEME}://auth?code=${encodeURIComponent(code)}`;
    return true;
  } catch {
    // Handoff failed (e.g. backend not updated yet): stay signed in on
    // the website instead of trapping the member on a dead deep link.
    try { sessionStorage.removeItem(CHALLENGE_KEY); } catch { /* ignore */ }
    return false;
  }
}
