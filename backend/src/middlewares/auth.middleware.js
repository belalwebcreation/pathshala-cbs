import { COOKIE_NAMES, MEMBER_STATUS } from '../constants/index.js';
import { userRepository } from '../repositories/user.repository.js';
import { verifyAccessToken } from '../services/token.service.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function extractAccessToken(req) {
  if (req.cookies?.[COOKIE_NAMES.ACCESS_TOKEN]) {
    return req.cookies[COOKIE_NAMES.ACCESS_TOKEN];
  }
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

/** Attaches req.user when a valid token is present; never rejects.
 *  Public GET routes use this so per-viewer state (myReaction,
 *  isBookmarked, likedByMe) survives a page refresh. */
export const optionalAuth = asyncHandler(async (req, _res, next) => {
  const token = extractAccessToken(req);
  if (token) {
    try {
      const payload = verifyAccessToken(token);
      const user = await userRepository.findByIdPublic(payload.sub);
      if (user && user.status !== MEMBER_STATUS.BANNED && user.status !== MEMBER_STATUS.SUSPENDED) {
        req.user = { id: String(user._id), username: user.username, role: user.role, status: user.status };
      }
    } catch { /* anonymous viewer */ }
  }
  next();
});

export const requireAuth = asyncHandler(async (req, _res, next) => {
  const token = extractAccessToken(req);
  if (!token) {
    throw ApiError.unauthorized('Authentication required', 'AUTH_REQUIRED');
  }

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    throw ApiError.unauthorized('Invalid or expired access token', 'ACCESS_TOKEN_INVALID');
  }

  const user = await userRepository.findByIdPublic(payload.sub);
  if (!user) {
    throw ApiError.unauthorized('User account not found', 'ACCOUNT_NOT_FOUND');
  }
  if (user.status === MEMBER_STATUS.BANNED) {
    throw ApiError.forbidden('Account is banned', 'ACCOUNT_BANNED');
  }
  if (user.status === MEMBER_STATUS.SUSPENDED) {
    throw ApiError.forbidden('Account is suspended', 'ACCOUNT_SUSPENDED');
  }

  req.user = {
    id: String(user._id),
    username: user.username,
    role: user.role,
    status: user.status,
  };
  next();
});
