import crypto from 'node:crypto';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';

const GRAPH_BASE = 'https://graph.facebook.com/v21.0';
const GRAPH_TIMEOUT_MS = 8000;

function graphFetch(fetchImpl, url) {
  return fetchImpl(url, { signal: AbortSignal.timeout(GRAPH_TIMEOUT_MS) });
}

/** appsecret_proof: HMAC-SHA256 of the user token keyed by the app secret. */
export function facebookAppSecretProof(accessToken, appSecret) {
  return crypto.createHmac('sha256', String(appSecret)).update(String(accessToken)).digest('hex');
}

export function isFacebookAuthConfigured(config = env) {
  return Boolean(config.FACEBOOK_APP_ID && config.FACEBOOK_APP_SECRET);
}

/**
 * Verifies a Facebook user access token server-side:
 * 1) debug_token with the app token (appId|appSecret) — token must be
 *    valid, unexpired, and issued for THIS app.
 * 2) /me with the user token for id/name/email/picture; id must match
 *    the debug_token user_id.
 * Never trust client-submitted id/email/name without this check.
 */
export async function verifyFacebookAccessToken(accessToken, { fetchImpl = fetch, config = env } = {}) {
  if (!isFacebookAuthConfigured(config)) {
    throw ApiError.serviceUnavailable(
      'Facebook login is not configured on the server (missing FACEBOOK_APP_ID/FACEBOOK_APP_SECRET)',
      'FACEBOOK_AUTH_NOT_CONFIGURED'
    );
  }
  const appToken = `${config.FACEBOOK_APP_ID}|${config.FACEBOOK_APP_SECRET}`;

  let debug;
  try {
    const url = `${GRAPH_BASE}/debug_token?input_token=${encodeURIComponent(accessToken)}&access_token=${encodeURIComponent(appToken)}`;
    const res = await graphFetch(fetchImpl, url);
    debug = await res.json().catch(() => null);
    if (!res.ok) throw new Error('debug_token failed');
  } catch {
    throw ApiError.unauthorized('Invalid or expired Facebook access token', 'INVALID_FACEBOOK_TOKEN');
  }
  const data = debug?.data;
  if (
    !data?.is_valid ||
    String(data.app_id) !== String(config.FACEBOOK_APP_ID) ||
    !data.user_id ||
    (data.expires_at && data.expires_at * 1000 < Date.now())
  ) {
    throw ApiError.unauthorized('Invalid or expired Facebook access token', 'INVALID_FACEBOOK_TOKEN');
  }

  let me;
  try {
    const proof = facebookAppSecretProof(accessToken, config.FACEBOOK_APP_SECRET);
    const url = `${GRAPH_BASE}/me?fields=id,name,email,picture.type(large)&access_token=${encodeURIComponent(accessToken)}&appsecret_proof=${proof}`;
    const res = await graphFetch(fetchImpl, url);
    me = await res.json().catch(() => null);
    if (!res.ok || !me?.id) throw new Error('/me failed');
  } catch {
    throw ApiError.unauthorized('Could not read Facebook profile', 'INVALID_FACEBOOK_TOKEN');
  }
  if (String(me.id) !== String(data.user_id)) {
    throw ApiError.unauthorized('Facebook token does not match profile', 'INVALID_FACEBOOK_TOKEN');
  }
  // Email permission is optional: many Facebook accounts have no email or
  // the user declines the email scope. Login still works via facebookId;
  // auth.service creates a placeholder email for brand-new accounts.
  const email = me.email ? String(me.email).toLowerCase() : null;
  return {
    facebookId: String(me.id),
    email,
    // Graph API only returns a confirmed email for the account.
    emailVerified: Boolean(email),
    fullName: (me.name || email?.split('@')[0] || 'Pathshala Member').trim().slice(0, 80),
    avatarUrl: me.picture?.data?.url || '',
  };
}

/**
 * OAuth dialog (redirect) flow: exchange the authorization `code` Facebook
 * sent to /auth/facebook/callback for a user access token, server-side with
 * the app secret (the secret never reaches the browser), then run the same
 * debug_token + /me verification as the token endpoint.
 * redirectUri must be exactly the one used in the dialog URL, on one of the
 * configured client origins, ending in /auth/facebook/callback — anything
 * else is rejected before calling Facebook.
 */
export function assertFacebookRedirectUri(redirectUri, config = env) {
  let url;
  try {
    url = new URL(redirectUri);
  } catch {
    throw ApiError.badRequest('Invalid Facebook redirect URI', null, 'INVALID_FACEBOOK_REDIRECT');
  }
  const origins =
    config.clientOrigins ||
    String(config.CLIENT_URLS || '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean);
  if (
    url.pathname !== '/auth/facebook/callback' ||
    url.search ||
    url.hash ||
    (origins.length === 0 || !origins.includes(url.origin))
  ) {
    throw ApiError.badRequest('Invalid Facebook redirect URI', null, 'INVALID_FACEBOOK_REDIRECT');
  }
  return url.toString();
}

export async function exchangeFacebookCode(code, redirectUri, { fetchImpl = fetch, config = env } = {}) {
  if (!isFacebookAuthConfigured(config)) {
    throw ApiError.serviceUnavailable(
      'Facebook login is not configured on the server (missing FACEBOOK_APP_ID/FACEBOOK_APP_SECRET)',
      'FACEBOOK_AUTH_NOT_CONFIGURED'
    );
  }
  const safeRedirectUri = assertFacebookRedirectUri(redirectUri, config);
  const params = new URLSearchParams({
    client_id: String(config.FACEBOOK_APP_ID),
    redirect_uri: safeRedirectUri,
    client_secret: String(config.FACEBOOK_APP_SECRET),
    code: String(code),
  });
  let body;
  try {
    const res = await graphFetch(fetchImpl, `${GRAPH_BASE}/oauth/access_token?${params.toString()}`);
    body = await res.json().catch(() => null);
    if (!res.ok || !body?.access_token) throw new Error('code exchange failed');
  } catch {
    throw ApiError.unauthorized('Invalid or expired Facebook login code', 'INVALID_FACEBOOK_CODE');
  }
  return verifyFacebookAccessToken(body.access_token, { fetchImpl, config });
}
