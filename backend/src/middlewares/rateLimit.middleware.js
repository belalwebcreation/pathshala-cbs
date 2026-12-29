import rateLimit from 'express-rate-limit';

// Authenticated limiters key by signed-in user (they run after
// requireAuth) so shared NAT/mobile IPs do not throttle each other
// and one abusive account cannot hide behind IP rotation; falls back
// to the IPv6-normalized IP. normalizeIpForRateLimit is hoisted.
function userOrIpKey(req) {
  return req.user?.id ? `user:${req.user.id}` : `ip:${normalizeIpForRateLimit(req.ip)}`;
}

export const globalRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 min
  max: 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many requests, please try again later.',
    code: 'RATE_LIMITED',
  },
});

export const messageRateLimiter = rateLimit({
  windowMs: 60 * 1000, max: 60, keyGenerator: userOrIpKey, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Sending too fast, please slow down.', code: 'RATE_LIMITED' },
});
export const reactionRateLimiter = rateLimit({
  windowMs: 60 * 1000, max: 120, keyGenerator: userOrIpKey, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many reactions, please slow down.', code: 'RATE_LIMITED' },
});
export const uploadRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 60, keyGenerator: userOrIpKey, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many uploads this hour.', code: 'RATE_LIMITED' },
});

// Storage file-access is hit once per media render, so the ceiling is
// generous; it exists to stop link-scraping loops, not normal browsing.
export const storageAccessRateLimiter = rateLimit({
  windowMs: 60 * 1000, max: 120, keyGenerator: userOrIpKey, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many file access requests, please slow down.', code: 'RATE_LIMITED' },
});
// Direct-upload completion: one per upload (init is capped at 60/hour),
// with headroom for retries.
export const storageCompleteRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 120, keyGenerator: userOrIpKey, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many uploads this hour.', code: 'RATE_LIMITED' },
});
export const searchRateLimiter = rateLimit({
  windowMs: 60 * 1000, max: 60, keyGenerator: userOrIpKey, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Searching too fast, please slow down.', code: 'RATE_LIMITED' },
});

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20, // keep in sync with AUTH_LIMITS.auth (declared below)
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many authentication attempts, please try again later.',
    code: 'AUTH_RATE_LIMITED',
  },
});

export const AUTH_LIMITS = {
  auth: { windowMs: 15 * 60 * 1000, max: 20 },
  // Refresh is hit on every reload / token expiry by every signed-in
  // user; on shared WiFi / mobile NAT many users share one IP, so the
  // ceiling must be far above the credential-attempt limit.
  refresh: { windowMs: 15 * 60 * 1000, max: 300 },
  // Failed password logins per IP+email: one account under attack does
  // not lock out everyone behind the same NAT, and vice versa.
  login: { windowMs: 15 * 60 * 1000, max: 15 },
};

/**
 * IPv6-safe IP key: mask IPv6 addresses to their /64 prefix so rotating
 * host bits cannot evade the limit (express-rate-limit 7.5 has no
 * ipKeyGenerator export). IPv4-mapped IPv6 collapses to the IPv4 form.
 */
export function normalizeIpForRateLimit(ip) {
  const value = String(ip || '').trim().toLowerCase();
  if (!value) return 'unknown';
  if (value.startsWith('::ffff:') && value.includes('.')) return value.slice(7);
  if (!value.includes(':')) return value;
  const [head, tail = ''] = value.split('::');
  const headParts = head ? head.split(':') : [];
  const tailParts = tail ? tail.split(':') : [];
  const parts = [...headParts, ...Array(Math.max(0, 8 - headParts.length - tailParts.length)).fill('0'), ...tailParts];
  return `${parts.slice(0, 4).join(':')}::/64`;
}

export function loginRateLimitKey(req) {
  const email = String(req.body?.email || '').trim().toLowerCase();
  return `${normalizeIpForRateLimit(req.ip)}:${email}`;
}

export const refreshRateLimiter = rateLimit({
  ...AUTH_LIMITS.refresh,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many session refresh requests, please try again later.',
    code: 'AUTH_RATE_LIMITED',
  },
});

export const loginRateLimiter = rateLimit({
  ...AUTH_LIMITS.login,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: loginRateLimitKey,
  skipSuccessfulRequests: true,
  message: {
    error: 'Too many login attempts, please try again later.',
    code: 'AUTH_RATE_LIMITED',
  },
});

// Feed write limiters (user-keyed, see userOrIpKey above).

export const postCreateRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  keyGenerator: userOrIpKey,
  message: { error: 'Posting too fast, please slow down.', code: 'RATE_LIMITED' },
});
export const commentRateLimiter = rateLimit({
  windowMs: 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  keyGenerator: userOrIpKey,
  message: { error: 'Commenting too fast, please slow down.', code: 'RATE_LIMITED' },
});

// Notification endpoints: badge/list polling is frequent but bounded;
// mutations (read/unread/delete/clear/preferences) get a tighter cap.
// Username availability checks are typed-keystroke frequent but must
// not become a username-enumeration firehose.
export const usernameCheckRateLimiter = rateLimit({
  windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false,
  keyGenerator: userOrIpKey,
  message: { error: 'Checking too fast, please slow down.', code: 'RATE_LIMITED' },
});

export const notificationReadRateLimiter = rateLimit({
  windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false,
  keyGenerator: userOrIpKey,
  message: { error: 'Too many notification requests, please slow down.', code: 'RATE_LIMITED' },
});
export const notificationWriteRateLimiter = rateLimit({
  windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false,
  keyGenerator: userOrIpKey,
  message: { error: 'Too many notification updates, please slow down.', code: 'RATE_LIMITED' },
});

// Group creation / member adding: spam-group and mass-add abuse caps.
export const groupCreateRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 10, standardHeaders: true, legacyHeaders: false,
  keyGenerator: userOrIpKey,
  message: { error: 'Too many groups created this hour.', code: 'RATE_LIMITED' },
});
export const groupAddMembersRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 30, standardHeaders: true, legacyHeaders: false,
  keyGenerator: userOrIpKey,
  message: { error: 'Adding members too fast, please slow down.', code: 'RATE_LIMITED' },
});

// Content reports: enough for genuine moderation help, not report spam.
export const reportRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 20, standardHeaders: true, legacyHeaders: false,
  keyGenerator: userOrIpKey,
  message: { error: 'Too many reports this hour, please slow down.', code: 'RATE_LIMITED' },
});
