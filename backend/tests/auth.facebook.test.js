import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv();

const { verifyFacebookAccessToken, isFacebookAuthConfigured } = await import(
  '../src/integrations/facebook/facebookAuth.client.js'
);
const { facebookAuthSchema } = await import('../src/validators/auth.validator.js');

const config = { FACEBOOK_APP_ID: '12345', FACEBOOK_APP_SECRET: 'secret' };

function mockFetch({ debug, me }) {
  return async (url) => {
    const body = url.includes('debug_token') ? debug : me;
    return { ok: Boolean(body), json: async () => body };
  };
}
const goodDebug = {
  data: { is_valid: true, app_id: '12345', user_id: '999', expires_at: Math.floor(Date.now() / 1000) + 3600 },
};
const goodMe = {
  id: '999',
  name: 'Test Reader',
  email: 'Reader@Example.com',
  picture: { data: { url: 'https://example.com/a.jpg' } },
};

test('facebookAuthSchema requires a token', () => {
  assert.equal(facebookAuthSchema.safeParse({ accessToken: 'x'.repeat(30) }).success, true);
  assert.equal(facebookAuthSchema.safeParse({}).success, false);
  assert.equal(facebookAuthSchema.safeParse({ accessToken: 'short' }).success, false);
});

test('503 when Facebook env missing', async () => {
  assert.equal(isFacebookAuthConfigured({}), false);
  await assert.rejects(
    verifyFacebookAccessToken('x'.repeat(30), { config: {}, fetchImpl: mockFetch({}) }),
    (e) => e.statusCode === 503 && e.code === 'FACEBOOK_AUTH_NOT_CONFIGURED'
  );
});

test('valid token returns profile', async () => {
  const p = await verifyFacebookAccessToken('tok', {
    config,
    fetchImpl: mockFetch({ debug: goodDebug, me: goodMe }),
  });
  assert.equal(p.facebookId, '999');
  assert.equal(p.email, 'reader@example.com');
  assert.equal(p.avatarUrl, 'https://example.com/a.jpg');
});

test('token for another app rejected', async () => {
  const debug = { data: { ...goodDebug.data, app_id: '777' } };
  await assert.rejects(
    verifyFacebookAccessToken('tok', { config, fetchImpl: mockFetch({ debug, me: goodMe }) }),
    (e) => e.statusCode === 401
  );
});

test('expired/invalid token rejected', async () => {
  const debug = { data: { ...goodDebug.data, is_valid: false } };
  await assert.rejects(
    verifyFacebookAccessToken('tok', { config, fetchImpl: mockFetch({ debug, me: goodMe }) }),
    (e) => e.statusCode === 401
  );
});

test('missing email permission is honest 400', async () => {
  const me = { id: '999', name: 'No Email' };
  await assert.rejects(
    verifyFacebookAccessToken('tok', { config, fetchImpl: mockFetch({ debug: goodDebug, me }) }),
    (e) => e.statusCode === 400 && e.code === 'FACEBOOK_EMAIL_REQUIRED'
  );
});

test('POST /auth/facebook without config returns 503', async () => {
  const { startTestServer } = await import('./helpers.js');
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/api/v1/auth/facebook`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ accessToken: 'x'.repeat(40) }),
    });
    assert.equal(res.status, 503);
  } finally {
    await srv.close();
  }
});
