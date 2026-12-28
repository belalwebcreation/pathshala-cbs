import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv, startTestServer } from './helpers.js';

setTestEnv();

const { signAccessToken } = await import('../src/services/token.service.js');
const { COOKIE_NAMES } = await import('../src/constants/index.js');

/**
 * Mobile Chrome cross-site cookie fallback: refresh/logout must accept the
 * refresh token from the JSON body (no cookie), and a Bearer header must
 * win over a stale cookie.
 */
test('POST /auth/refresh accepts refreshToken from body without cookie', async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: 'body-token-that-does-not-exist' }),
    });
    // Body token was read (invalid session), not "missing" (cookie-only path).
    // Without a DB the lookup may fail with 500 instead — either proves the
    // request got past the missing-token guard.
    const data = await res.json().catch(() => ({}));
    assert.notEqual(data.code, 'REFRESH_MISSING');
  } finally {
    await srv.close();
  }
});

test('POST /auth/logout accepts refreshToken from body', async () => {
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/api/v1/auth/logout`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: 'unknown-token' }),
    });
    // 200 when DB lookup resolves empty; 500 without DB. Never 400/401.
    assert.ok([200, 500].includes(res.status), `unexpected ${res.status}`);
  } finally {
    await srv.close();
  }
});

test('Bearer header wins over stale access cookie', async () => {
  const srv = await startTestServer();
  try {
    const cookieToken = signAccessToken({ _id: '507f1f77bcf86cd799439011', role: 'member', status: 'active' });
    const res = await fetch(`${srv.baseUrl}/api/v1/auth/me`, {
      headers: {
        authorization: 'Bearer garbage-token',
        cookie: `${COOKIE_NAMES.ACCESS_TOKEN}=${cookieToken}`,
      },
    });
    // Garbage Bearer is rejected before DB lookup, proving it was chosen
    // over the (valid) cookie.
    assert.equal(res.status, 401);
    const data = await res.json();
    assert.equal(data.code, 'ACCESS_TOKEN_INVALID');
  } finally {
    await srv.close();
  }
});
