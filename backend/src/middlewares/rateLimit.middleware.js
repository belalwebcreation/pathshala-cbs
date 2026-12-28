import rateLimit from 'express-rate-limit';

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
  windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Sending too fast, please slow down.', code: 'RATE_LIMITED' },
});
export const reactionRateLimiter = rateLimit({
  windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many reactions, please slow down.', code: 'RATE_LIMITED' },
});
export const uploadRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many uploads this hour.', code: 'RATE_LIMITED' },
});

// Storage file-access is hit once per media render, so the ceiling is
// generous; it exists to stop link-scraping loops, not normal browsing.
export const storageAccessRateLimiter = rateLimit({
  windowMs: 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many file access requests, please slow down.', code: 'RATE_LIMITED' },
});
// Direct-upload completion: one per upload (init is capped at 60/hour),
// with headroom for retries.
export const storageCompleteRateLimiter = rateLimit({
  windowMs: 60 * 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Too many uploads this hour.', code: 'RATE_LIMITED' },
});
export const searchRateLimiter = rateLimit({
  windowMs: 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Searching too fast, please slow down.', code: 'RATE_LIMITED' },
});

export const authRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Too many authentication attempts, please try again later.',
    code: 'AUTH_RATE_LIMITED',
  },
});
