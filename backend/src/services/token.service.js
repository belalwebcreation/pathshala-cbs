import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { COOKIE_NAMES } from '../constants/index.js';
import { randomToken, sha256 } from '../utils/crypto.js';

export function signAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      role: user.role,
      status: user.status,
      type: 'access',
    },
    env.JWT_ACCESS_SECRET,
    { expiresIn: env.JWT_ACCESS_EXPIRES_IN }
  );
}

export function verifyAccessToken(token) {
  const payload = jwt.verify(token, env.JWT_ACCESS_SECRET);
  if (payload.type !== 'access') {
    throw new Error('Unexpected token type');
  }
  return payload;
}

export function createRefreshTokenPair() {
  const rawToken = randomToken(48);
  const tokenHash = sha256(rawToken);
  const expiresAt = new Date(
    Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000
  );
  return { rawToken, tokenHash, expiresAt };
}

function getBaseCookieOptions() {
  return {
    httpOnly: true,
    secure: env.isProduction,
    sameSite: env.COOKIE_SAME_SITE,
    ...(env.COOKIE_DOMAIN ? { domain: env.COOKIE_DOMAIN } : {}),
  };
}

export function setAuthCookies(res, { accessToken, refreshToken }) {
  const base = getBaseCookieOptions();
  res.cookie(COOKIE_NAMES.ACCESS_TOKEN, accessToken, {
    ...base,
    path: '/',
    maxAge: 15 * 60 * 1000, // 15 min
  });
  res.cookie(COOKIE_NAMES.REFRESH_TOKEN, refreshToken, {
    ...base,
    path: '/api/v1/auth',
    maxAge: env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000,
  });
}

export function clearAuthCookies(res) {
  const base = getBaseCookieOptions();
  res.clearCookie(COOKIE_NAMES.ACCESS_TOKEN, { ...base, path: '/' });
  res.clearCookie(COOKIE_NAMES.REFRESH_TOKEN, { ...base, path: '/api/v1/auth' });
}
