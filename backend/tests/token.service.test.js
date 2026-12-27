import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv();

const {
  signAccessToken,
  verifyAccessToken,
  createRefreshTokenPair,
  setAuthCookies,
  clearAuthCookies,
} = await import('../src/services/token.service.js');
const { sha256, randomToken, timingSafeEqualHex } = await import(
  '../src/utils/crypto.js'
);

test('access token round-trips subject, role and type', () => {
  const token = signAccessToken({ _id: 'user-1', role: 'member', status: 'active' });
  const payload = verifyAccessToken(token);
  assert.equal(payload.sub, 'user-1');
  assert.equal(payload.role, 'member');
  assert.equal(payload.type, 'access');
});

test('verifyAccessToken rejects tampered and garbage tokens', () => {
  const token = signAccessToken({ _id: 'user-1', role: 'member', status: 'active' });
  const tampered = `${token.slice(0, -2)}xx`;
  assert.throws(() => verifyAccessToken(tampered));
  assert.throws(() => verifyAccessToken('not-a-jwt'));
});

test('refresh token pair stores only the SHA-256 hash, expiring in the future', () => {
  const { rawToken, tokenHash, expiresAt } = createRefreshTokenPair();
  assert.ok(rawToken.length >= 32);
  assert.equal(tokenHash, sha256(rawToken));
  assert.notEqual(tokenHash, rawToken);
  assert.ok(expiresAt.getTime() > Date.now());
  // Rotation: each pair is unique
  assert.notEqual(createRefreshTokenPair().rawToken, rawToken);
});

test('auth cookies are httpOnly with refresh scoped to the auth path', () => {
  const set = [];
  const res = {
    cookie: (name, value, options) => set.push({ name, value, options }),
    clearCookie: (name, options) => set.push({ name, cleared: true, options }),
  };
  setAuthCookies(res, { accessToken: 'a', refreshToken: 'r' });
  assert.equal(set.length, 2);
  for (const cookie of set) assert.equal(cookie.options.httpOnly, true);
  const refresh = set.find((c) => c.value === 'r');
  assert.equal(refresh.options.path, '/api/v1/auth');

  set.length = 0;
  clearAuthCookies(res);
  assert.equal(set.filter((c) => c.cleared).length, 2);
});

test('crypto helpers: sha256 stable, randomToken unique, timing-safe compare', () => {
  assert.equal(sha256('abc'), sha256('abc'));
  assert.notEqual(sha256('abc'), sha256('abd'));
  assert.notEqual(randomToken(), randomToken());
  assert.equal(timingSafeEqualHex(sha256('a'), sha256('a')), true);
  assert.equal(timingSafeEqualHex(sha256('a'), sha256('b')), false);
  assert.equal(timingSafeEqualHex('abcd', 'abcdef'), false);
});
