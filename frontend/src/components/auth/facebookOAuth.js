import { env } from '@/config/env';

/**
 * Facebook Login via the OAuth dialog REDIRECT flow (not the JS SDK popup —
 * FB.login's popup could land the user on facebook.com/home.php instead of
 * the auth dialog). Clicking the button sends the whole page to
 * facebook.com/v21.0/dialog/oauth; Facebook redirects back to
 * /auth/facebook/callback?code=...&state=..., and the callback page POSTs
 * the code to /api/v1/auth/facebook/code, where the backend exchanges it
 * with the app secret server-side.
 *
 * Meta app settings required: Facebook Login > Settings > Valid OAuth
 * Redirect URIs must contain exactly:
 *   https://pathshala-cbs.pages.dev/auth/facebook/callback
 * (plus http://localhost:5173/auth/facebook/callback for local dev).
 */
export const FACEBOOK_CALLBACK_PATH = '/auth/facebook/callback';
const STORAGE_KEY = 'pathshala.fb.oauth';

export function facebookRedirectUri() {
  return `${window.location.origin}${FACEBOOK_CALLBACK_PATH}`;
}

function randomState() {
  const bytes = new Uint8Array(24);
  window.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function buildFacebookOAuthUrl({ appId, redirectUri, state }) {
  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    state,
    scope: 'public_profile,email',
    response_type: 'code',
  });
  return `https://www.facebook.com/v21.0/dialog/oauth?${params.toString()}`;
}

/** Only same-site paths may be used as the post-login destination. */
export function safeReturnTo(value) {
  if (typeof value !== 'string') return '';
  if (!value.startsWith('/') || value.startsWith('//') || value.startsWith(FACEBOOK_CALLBACK_PATH)) return '';
  return value;
}

export function startFacebookLogin({ returnTo = '' } = {}) {
  const state = randomState();
  try {
    window.sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ state, returnTo: safeReturnTo(returnTo), createdAt: Date.now() })
    );
  } catch {
    // sessionStorage unavailable (private mode): state check will fail on
    // callback and the user is sent back to /login with an honest error.
  }
  window.location.assign(
    buildFacebookOAuthUrl({ appId: env.facebookAppId, redirectUri: facebookRedirectUri(), state })
  );
}

/** Read + clear the pending OAuth attempt; returns null if absent/stale. */
export function consumeFacebookOAuthAttempt() {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    window.sessionStorage.removeItem(STORAGE_KEY);
    if (!raw) return null;
    const attempt = JSON.parse(raw);
    if (!attempt?.state || Date.now() - (attempt.createdAt || 0) > 15 * 60 * 1000) return null;
    return attempt;
  } catch {
    return null;
  }
}
