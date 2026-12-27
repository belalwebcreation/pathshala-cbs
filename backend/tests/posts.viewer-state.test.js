import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv();

// Regression: feed GET routes had no auth middleware, so req.user was
// always undefined and myReaction/isBookmarked came back empty after
// a page refresh even though the reaction was saved in MongoDB.
test('optionalAuth attaches viewer from cookie, anonymous otherwise', async () => {
  const { optionalAuth } = await import('../src/middlewares/auth.middleware.js');
  const { userRepository } = await import('../src/repositories/user.repository.js');
  const { signAccessToken } = await import('../src/services/token.service.js');
  const { COOKIE_NAMES } = await import('../src/constants/index.js');

  const uid = '507f1f77bcf86cd799439011';
  const orig = userRepository.findByIdPublic;
  userRepository.findByIdPublic = async () => ({ _id: uid, username: 'belal', role: 'member', status: 'active' });
  try {
    const token = signAccessToken({ _id: uid, role: 'member' });
    const req = { cookies: { [COOKIE_NAMES.ACCESS_TOKEN]: token }, headers: {} };
    await optionalAuth(req, {}, () => {});
    assert.equal(req.user?.id, uid);

    const anon = { cookies: {}, headers: {} };
    await optionalAuth(anon, {}, () => {});
    assert.equal(anon.user, undefined);

    const bad = { cookies: { [COOKIE_NAMES.ACCESS_TOKEN]: 'junk' }, headers: {} };
    await optionalAuth(bad, {}, () => {});
    assert.equal(bad.user, undefined);
  } finally {
    userRepository.findByIdPublic = orig;
  }
});

test('public post GET routes run optionalAuth (viewer state survives refresh)', () => {
  const src = readFileSync(new URL('../src/routes/posts.routes.js', import.meta.url), 'utf8');
  for (const route of ["'/',", "'/:id',", "'/:id/comments',"]) {
    const idx = src.indexOf(route);
    assert.ok(idx > -1 && src.slice(idx, idx + 120).includes('optionalAuth'), route);
  }
});
