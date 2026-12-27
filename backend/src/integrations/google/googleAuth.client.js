import { OAuth2Client } from 'google-auth-library';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';

let client = null;

function getClient() {
  if (!env.GOOGLE_CLIENT_ID) {
    throw ApiError.internal(
      'Google OAuth is not configured on the server (missing GOOGLE_CLIENT_ID)',
      'GOOGLE_AUTH_NOT_CONFIGURED'
    );
  }
  if (!client) {
    client = new OAuth2Client(env.GOOGLE_CLIENT_ID);
  }
  return client;
}

/**
 * Verifies a Google Identity Services ID token server-side.
 * Never trust client-submitted email, name, or googleId without verifying this token.
 */
export async function verifyGoogleIdToken(idToken) {
  const oauthClient = getClient();

  let ticket;
  try {
    ticket = await oauthClient.verifyIdToken({
      idToken,
      audience: env.GOOGLE_CLIENT_ID,
    });
  } catch {
    throw ApiError.unauthorized('Invalid or expired Google identity token', 'INVALID_GOOGLE_TOKEN');
  }

  const payload = ticket.getPayload();
  if (!payload || !payload.sub || !payload.email) {
    throw ApiError.unauthorized('Google identity token missing required claims', 'INVALID_GOOGLE_CLAIMS');
  }

  if (!payload.email_verified) {
    throw ApiError.forbidden('Google email address must be verified', 'EMAIL_NOT_VERIFIED');
  }

  return {
    googleId: payload.sub,
    email: payload.email.toLowerCase(),
    emailVerified: Boolean(payload.email_verified),
    fullName: (payload.name || payload.email.split('@')[0]).trim().slice(0, 80),
    avatarUrl: payload.picture || '',
  };
}
