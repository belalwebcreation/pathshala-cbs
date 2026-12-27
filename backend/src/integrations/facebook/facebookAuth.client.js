import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';

const GRAPH_BASE = 'https://graph.facebook.com/v21.0';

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
    const res = await fetchImpl(url);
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
    const url = `${GRAPH_BASE}/me?fields=id,name,email,picture.type(large)&access_token=${encodeURIComponent(accessToken)}`;
    const res = await fetchImpl(url);
    me = await res.json().catch(() => null);
    if (!res.ok || !me?.id) throw new Error('/me failed');
  } catch {
    throw ApiError.unauthorized('Could not read Facebook profile', 'INVALID_FACEBOOK_TOKEN');
  }
  if (String(me.id) !== String(data.user_id)) {
    throw ApiError.unauthorized('Facebook token does not match profile', 'INVALID_FACEBOOK_TOKEN');
  }
  if (!me.email) {
    throw ApiError.badRequest(
      'Facebook account has no email permission. Allow email access, or sign in with Google/email instead.',
      null,
      'FACEBOOK_EMAIL_REQUIRED'
    );
  }
  return {
    facebookId: String(me.id),
    email: String(me.email).toLowerCase(),
    // Graph API only returns a confirmed email for the account.
    emailVerified: true,
    fullName: (me.name || me.email.split('@')[0]).trim().slice(0, 80),
    avatarUrl: me.picture?.data?.url || '',
  };
}
