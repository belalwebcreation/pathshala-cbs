import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { MEMBER_STATUS, RESERVED_USERNAMES, ROLES } from '../constants/index.js';
import { exchangeFacebookCode, verifyFacebookAccessToken } from '../integrations/facebook/facebookAuth.client.js';
import { verifyGoogleIdToken } from '../integrations/google/googleAuth.client.js';
import { sessionRepository } from '../repositories/session.repository.js';
import { userRepository } from '../repositories/user.repository.js';
import { ApiError } from '../utils/ApiError.js';
import { sha256 } from '../utils/crypto.js';
import { createRefreshTokenPair, signAccessToken } from './token.service.js';

const BCRYPT_ROUNDS = 12;

// Compared against when the account does not exist / has no password, so
// login response time does not reveal whether an email is registered.
const DUMMY_PASSWORD_HASH =
  '$2b$12$nbxNdCfLzTNZaqD04IDizOw6BM9VU/PD7LjbCZpAYMP0NQsJ5FkG.';

// Two tabs refreshing at the same moment: the loser of the atomic claim
// may still rotate if the token was rotated (not logged out / reused)
// within this window and the family still has a live successor.
export const REFRESH_GRACE_MS = 15_000;
// Micro-race: winner claimed old token but successor create() may not have
// landed yet when loser looks. Retry briefly before declaring reuse.
export const SUCCESSOR_LOOKUP_DELAYS_MS = [20, 40, 80, 160];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function findSuccessorWithRetry(tokenFamily) {
  let successor = await sessionRepository.findActiveByFamily(tokenFamily);
  for (const delay of SUCCESSOR_LOOKUP_DELAYS_MS) {
    if (successor) break;
    await sleep(delay);
    successor = await sessionRepository.findActiveByFamily(tokenFamily);
  }
  return successor;
}

async function generateUniqueUsername(seed) {
  const cleaned = String(seed || 'reader')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 22);
  const base = cleaned.length >= 3 ? cleaned : 'reader';

  if (!RESERVED_USERNAMES.has(base) && !(await userRepository.isUsernameTaken(base))) {
    return base;
  }

  for (let i = 0; i < 6; i += 1) {
    const suffix = crypto.randomInt(100, 9999);
    const candidate = `${base.slice(0, 24)}_${suffix}`;
    if (!(await userRepository.isUsernameTaken(candidate))) {
      return candidate;
    }
  }
  return `reader_${Date.now().toString(36).slice(-6)}`;
}

async function issueSession(user, { userAgent = '', ipAddress = '' }, existingFamily = null) {
  const accessToken = signAccessToken(user);
  const { rawToken, tokenHash, expiresAt } = createRefreshTokenPair();
  const tokenFamily = existingFamily || crypto.randomUUID();

  await sessionRepository.create({
    userId: user._id,
    refreshTokenHash: tokenHash,
    tokenFamily,
    userAgent: String(userAgent).slice(0, 256),
    ipAddress: String(ipAddress).slice(0, 64),
    expiresAt,
  });

  return { accessToken, refreshToken: rawToken };
}

/**
 * The signed-in member's own payload (login/register/refresh/auth-me).
 * Includes their own location, full privacy preferences and join date
 * so profile/settings screens do not need a second fetch; never email,
 * provider ids, password hash or Cloudinary publicIds.
 */
export function toSafeAuthUser(user) {
  const privacy = user.privacy || {};
  return {
    id: String(user._id),
    fullName: user.fullName,
    username: user.username,
    emailVerified: user.emailVerified,
    // Legacy placeholder accounts predate the flag; derive from the
    // placeholder domain when the email happens to be selected.
    hasRealEmail:
      user.hasRealEmail ??
      !(typeof user.email === 'string' && user.email.endsWith('@facebook.pathshala.local')),
    authProvider: user.authProvider,
    avatarUrl: user.avatarUrl || '',
    coverUrl: user.coverUrl || '',
    bio: user.bio || '',
    location: user.location || '',
    privacy: {
      showLocation: privacy.showLocation !== false,
      showReadingLists: privacy.showReadingLists !== false,
      allowMessages: privacy.allowMessages !== false,
      showOnlineStatus: privacy.showOnlineStatus !== false,
      showLastSeen: privacy.showLastSeen !== false,
      readReceipts: privacy.readReceipts !== false,
    },
    role: user.role,
    status: user.status,
    onboardingCompleted: Boolean(user.onboardingCompleted),
    interests: user.interests || [],
    favoriteGenres: user.favoriteGenres || [],
    stats: user.stats || {},
    createdAt: user.createdAt || null,
    usernameChangedAt: user.usernameChangedAt || null,
  };
}

/**
 * Pre-account-takeover guard for OAuth-by-email linking.
 *
 * Local registration has no email verification, so an attacker can
 * pre-register victim@example.com with their own password. When the real
 * owner later signs in with Google/Facebook (provider-verified email),
 * linking must NOT leave the attacker's password (or sessions) alive:
 * clear passwordHash, mark the email verified, revoke every existing
 * session, and make the OAuth provider the account's authProvider.
 * An already-verified account keeps its password — linking is then a
 * legitimate second sign-in method.
 */
export async function linkOAuthToExistingAccount(existing, provider, providerId) {
  const providerField = provider === 'google' ? 'googleId' : 'facebookId';
  const isUnverifiedLocal = !existing.emailVerified && Boolean(existing.passwordHash);
  await userRepository.linkOAuthAccount(existing._id, {
    providerField,
    providerId,
    emailVerified: true,
    authProvider: isUnverifiedLocal ? provider : undefined,
    clearPassword: isUnverifiedLocal,
  });
  if (isUnverifiedLocal) {
    await sessionRepository.revokeAllForUser(existing._id, 'inactive');
    delete existing.passwordHash;
    existing.authProvider = provider;
  }
  existing[providerField] = providerId;
  existing.emailVerified = true;
  existing.hasRealEmail = true;
  return existing;
}

export const authService = {
  async loginWithGoogle({ idToken, userAgent, ipAddress }) {
    const googleProfile = await verifyGoogleIdToken(idToken);

    let user = await userRepository.findByGoogleId(googleProfile.googleId);
    let isNewUser = false;

    if (!user) {
      const existingByEmail = await userRepository.findByEmailForLogin(googleProfile.email);
      if (existingByEmail) {
        if (existingByEmail.googleId && existingByEmail.googleId !== googleProfile.googleId) {
          throw ApiError.conflict('This email is already linked to another Google account');
        }
        // Only auto-link on a provider-verified email; an unverified
        // Google email must not claim an existing account.
        if (!googleProfile.emailVerified && !existingByEmail.googleId) {
          throw ApiError.conflict(
            'An account with this email already exists. Sign in with your password first.',
            'EMAIL_EXISTS'
          );
        }
        user = existingByEmail.googleId
          ? existingByEmail
          : await linkOAuthToExistingAccount(existingByEmail, 'google', googleProfile.googleId);
      } else {
        const username = await generateUniqueUsername(googleProfile.email.split('@')[0]);
        const created = await userRepository.createUser({
          fullName: googleProfile.fullName,
          username,
          email: googleProfile.email,
          emailVerified: googleProfile.emailVerified,
          hasRealEmail: true,
          authProvider: 'google',
          googleId: googleProfile.googleId,
          avatarUrl: googleProfile.avatarUrl,
          role: ROLES.MEMBER,
          status: MEMBER_STATUS.ACTIVE,
          onboardingCompleted: false,
        });
        user = created.toObject();
        isNewUser = true;
      }
    }

    if (user.status === MEMBER_STATUS.BANNED) {
      throw ApiError.forbidden('This account has been banned', 'ACCOUNT_BANNED');
    }
    if (user.status === MEMBER_STATUS.SUSPENDED) {
      throw ApiError.forbidden('This account is temporarily suspended', 'ACCOUNT_SUSPENDED');
    }

    const tokens = await issueSession(user, { userAgent, ipAddress });
    await userRepository.updateLastSeen(user._id);

    return {
      user: toSafeAuthUser(user),
      isNewUser,
      tokens,
    };
  },

  async loginWithFacebook({ accessToken, userAgent, ipAddress }) {
    const fbProfile = await verifyFacebookAccessToken(accessToken);
    return this.loginWithFacebookProfile(fbProfile, { userAgent, ipAddress });
  },

  /** OAuth dialog redirect flow: code -> token (app secret, server-side) -> profile. */
  async loginWithFacebookCode({ code, redirectUri, userAgent, ipAddress }) {
    const fbProfile = await exchangeFacebookCode(code, redirectUri);
    return this.loginWithFacebookProfile(fbProfile, { userAgent, ipAddress });
  },

  async loginWithFacebookProfile(fbProfile, { userAgent, ipAddress }) {

    let user = await userRepository.findByFacebookId(fbProfile.facebookId);
    let isNewUser = false;

    if (!user) {
      // No email permission: skip email linking, create with placeholder below.
      const existingByEmail = fbProfile.email
        ? await userRepository.findByEmailForLogin(fbProfile.email)
        : null;
      if (existingByEmail) {
        if (existingByEmail.facebookId && existingByEmail.facebookId !== fbProfile.facebookId) {
          throw ApiError.conflict('This email is already linked to another Facebook account');
        }
        // Graph only returns a confirmed email, so linking is safe —
        // with the pre-account-takeover guard for unverified locals.
        user = existingByEmail.facebookId
          ? existingByEmail
          : await linkOAuthToExistingAccount(existingByEmail, 'facebook', fbProfile.facebookId);
      } else {
        const email = fbProfile.email || `fb_${fbProfile.facebookId}@facebook.pathshala.local`;
        const username = await generateUniqueUsername(
          fbProfile.email ? fbProfile.email.split('@')[0] : fbProfile.fullName
        );
        const created = await userRepository.createUser({
          fullName: fbProfile.fullName,
          username,
          email,
          emailVerified: fbProfile.email ? fbProfile.emailVerified : false,
          hasRealEmail: Boolean(fbProfile.email),
          authProvider: 'facebook',
          facebookId: fbProfile.facebookId,
          avatarUrl: fbProfile.avatarUrl,
          role: ROLES.MEMBER,
          status: MEMBER_STATUS.ACTIVE,
          onboardingCompleted: false,
        });
        user = created.toObject();
        isNewUser = true;
      }
    }

    if (user.status === MEMBER_STATUS.BANNED) {
      throw ApiError.forbidden('This account has been banned', 'ACCOUNT_BANNED');
    }
    if (user.status === MEMBER_STATUS.SUSPENDED) {
      throw ApiError.forbidden('This account is temporarily suspended', 'ACCOUNT_SUSPENDED');
    }

    const tokens = await issueSession(user, { userAgent, ipAddress });
    await userRepository.updateLastSeen(user._id);

    return { user: toSafeAuthUser(user), isNewUser, tokens };
  },

  async registerWithPassword({ fullName, email, password, acceptGuidelines, userAgent, ipAddress }) {
    if (!acceptGuidelines) {
      throw ApiError.badRequest('Community guidelines must be accepted', null, 'GUIDELINES_REQUIRED');
    }

    const normalizedEmail = email.toLowerCase();
    const existing = await userRepository.findByEmailForLogin(normalizedEmail);
    if (existing) {
      throw ApiError.conflict('An account with this email already exists', 'EMAIL_EXISTS');
    }

    const username = await generateUniqueUsername(normalizedEmail.split('@')[0]);
    const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

    const created = await userRepository.createUser({
      fullName,
      username,
      email: normalizedEmail,
      emailVerified: false,
      hasRealEmail: true,
      authProvider: 'local',
      passwordHash,
      role: ROLES.MEMBER,
      status: MEMBER_STATUS.ACTIVE,
      onboardingCompleted: false,
      acceptedGuidelinesAt: new Date(),
    });

    const user = created.toObject();
    const tokens = await issueSession(user, { userAgent, ipAddress });

    return {
      user: toSafeAuthUser(user),
      tokens,
    };
  },

  async loginWithPassword({ email, password, userAgent, ipAddress }) {
    const user = await userRepository.findByEmailForLogin(email);
    // Always run a bcrypt compare (dummy hash when there is no usable
    // credential) so timing does not reveal registered emails.
    const match = await bcrypt.compare(password, user?.passwordHash || DUMMY_PASSWORD_HASH);
    if (!user || !user.passwordHash || !match) {
      throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    if (user.status === MEMBER_STATUS.BANNED) {
      throw ApiError.forbidden('This account has been banned', 'ACCOUNT_BANNED');
    }
    if (user.status === MEMBER_STATUS.SUSPENDED) {
      throw ApiError.forbidden('This account is temporarily suspended', 'ACCOUNT_SUSPENDED');
    }

    const tokens = await issueSession(user, { userAgent, ipAddress });
    await userRepository.updateLastSeen(user._id);

    return {
      user: toSafeAuthUser(user),
      tokens,
    };
  },

  async rotateRefreshToken({ rawRefreshToken, userAgent, ipAddress }) {
    if (!rawRefreshToken) {
      throw ApiError.unauthorized('Refresh token missing', 'REFRESH_MISSING');
    }

    const tokenHash = sha256(rawRefreshToken);
    // Atomic claim: exactly one concurrent refresh wins rotation.
    const claimedSession = await sessionRepository.claimActiveByTokenHash(tokenHash);

    let session = claimedSession;
    if (!session) {
      const oldSession = await sessionRepository.findAnyByTokenHash(tokenHash);
      const rotatedRecently =
        oldSession?.isRevoked &&
        oldSession.revokeReason === 'rotated' &&
        oldSession.revokedAt &&
        Date.now() - new Date(oldSession.revokedAt).getTime() <= REFRESH_GRACE_MS &&
        new Date(oldSession.expiresAt).getTime() > Date.now();
      if (rotatedRecently) {
        // Concurrent tab lost the claim race — not token theft. Allow
        // rotation while the family still has a live successor.
        const successor = await findSuccessorWithRetry(oldSession.tokenFamily);
        if (successor) session = oldSession;
      }
      if (!session) {
        // Genuine reuse of a revoked/expired token: kill the family.
        if (oldSession?.tokenFamily) {
          await sessionRepository.revokeFamily(oldSession.tokenFamily, 'reuse');
        }
        throw ApiError.unauthorized('Invalid or expired refresh session', 'REFRESH_INVALID');
      }
    }

    const user = await userRepository.findByIdPublic(session.userId);
    if (!user || user.status === MEMBER_STATUS.BANNED || user.status === MEMBER_STATUS.SUSPENDED) {
      await sessionRepository.revokeFamily(session.tokenFamily, 'inactive');
      throw ApiError.unauthorized('Account is no longer active', 'ACCOUNT_INACTIVE');
    }

    const tokens = await issueSession(user, { userAgent, ipAddress }, session.tokenFamily);

    return {
      user: toSafeAuthUser(user),
      tokens,
    };
  },

  async logout({ rawRefreshToken }) {
    if (!rawRefreshToken) return;
    const tokenHash = sha256(rawRefreshToken);
    const existing = await sessionRepository.findAnyByTokenHash(tokenHash);
    if (existing && !existing.isRevoked) {
      await sessionRepository.revokeById(existing._id, 'logout');
    }
  },

  /** Revoke every session of the user (all devices, including this one). */
  async logoutAll(userId) {
    const result = await sessionRepository.revokeAllForUser(userId, 'logout_all');
    return { revokedCount: result?.modifiedCount ?? 0 };
  },

  /** Active sessions for Settings; token hashes never leave the server. */
  async listSessions(userId, rawRefreshToken = '') {
    const sessions = await sessionRepository.listActiveForUser(userId);
    const currentHash = rawRefreshToken ? sha256(rawRefreshToken) : null;
    return sessions.map((session) => ({
      id: String(session._id),
      userAgent: session.userAgent || '',
      ipAddress: session.ipAddress || '',
      createdAt: session.createdAt,
      expiresAt: session.expiresAt,
      isCurrent: Boolean(currentHash && session.refreshTokenHash === currentHash),
    }));
  },

  async getCurrentUser(userId) {
    const user = await userRepository.findByIdPublic(userId);
    if (!user) {
      throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
    }
    return toSafeAuthUser(user);
  },
};
