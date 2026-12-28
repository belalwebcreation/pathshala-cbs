import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { MEMBER_STATUS, ROLES } from '../constants/index.js';
import { exchangeFacebookCode, verifyFacebookAccessToken } from '../integrations/facebook/facebookAuth.client.js';
import { verifyGoogleIdToken } from '../integrations/google/googleAuth.client.js';
import { sessionRepository } from '../repositories/session.repository.js';
import { userRepository } from '../repositories/user.repository.js';
import { ApiError } from '../utils/ApiError.js';
import { sha256 } from '../utils/crypto.js';
import { createRefreshTokenPair, signAccessToken } from './token.service.js';

const BCRYPT_ROUNDS = 12;

async function generateUniqueUsername(seed) {
  const cleaned = String(seed || 'reader')
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '')
    .slice(0, 22);
  const base = cleaned.length >= 3 ? cleaned : 'reader';

  if (!(await userRepository.isUsernameTaken(base))) {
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

function toSafeAuthUser(user) {
  return {
    id: String(user._id),
    fullName: user.fullName,
    username: user.username,
    emailVerified: user.emailVerified,
    authProvider: user.authProvider,
    avatarUrl: user.avatarUrl || '',
    coverUrl: user.coverUrl || '',
    bio: user.bio || '',
    role: user.role,
    status: user.status,
    onboardingCompleted: Boolean(user.onboardingCompleted),
    interests: user.interests || [],
    favoriteGenres: user.favoriteGenres || [],
    stats: user.stats || {},
  };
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
        user = existingByEmail;
      } else {
        const username = await generateUniqueUsername(googleProfile.email.split('@')[0]);
        const created = await userRepository.createUser({
          fullName: googleProfile.fullName,
          username,
          email: googleProfile.email,
          emailVerified: googleProfile.emailVerified,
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
        // Link Facebook to the existing (verified-email) account.
        if (!existingByEmail.facebookId) {
          await userRepository.linkFacebookId(existingByEmail._id, fbProfile.facebookId);
        }
        user = existingByEmail;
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
    if (!user || !user.passwordHash) {
      throw ApiError.unauthorized('Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const match = await bcrypt.compare(password, user.passwordHash);
    if (!match) {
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
    const activeSession = await sessionRepository.findActiveByTokenHash(tokenHash);

    if (!activeSession) {
      // Reuse detection: if a previously revoked token is replayed, revoke entire family
      const oldSession = await sessionRepository.findAnyByTokenHash(tokenHash);
      if (oldSession?.tokenFamily) {
        await sessionRepository.revokeFamily(oldSession.tokenFamily);
      }
      throw ApiError.unauthorized('Invalid or expired refresh session', 'REFRESH_INVALID');
    }

    const user = await userRepository.findByIdPublic(activeSession.userId);
    if (!user || user.status === MEMBER_STATUS.BANNED || user.status === MEMBER_STATUS.SUSPENDED) {
      await sessionRepository.revokeFamily(activeSession.tokenFamily);
      throw ApiError.unauthorized('Account is no longer active', 'ACCOUNT_INACTIVE');
    }

    // Revoke current token and issue a new rotated token in the same family
    await sessionRepository.revokeById(activeSession._id);
    const tokens = await issueSession(user, { userAgent, ipAddress }, activeSession.tokenFamily);

    return {
      user: toSafeAuthUser(user),
      tokens,
    };
  },

  async logout({ rawRefreshToken }) {
    if (!rawRefreshToken) return;
    const tokenHash = sha256(rawRefreshToken);
    const existing = await sessionRepository.findAnyByTokenHash(tokenHash);
    if (existing) {
      await sessionRepository.revokeById(existing._id);
    }
  },

  async getCurrentUser(userId) {
    const user = await userRepository.findByIdPublic(userId);
    if (!user) {
      throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
    }
    return toSafeAuthUser(user);
  },
};
