import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv();

const { verifyFacebookAccessToken, exchangeFacebookCode, assertFacebookRedirectUri, isFacebookAuthConfigured } =
  await import('../src/integrations/facebook/facebookAuth.client.js');
const { facebookAuthSchema, facebookCodeAuthSchema } = await import('../src/validators/auth.validator.js');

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

test('missing email permission still returns profile (email null, unverified)', async () => {
  const me = { id: '999', name: 'No Email' };
  const p = await verifyFacebookAccessToken('tok', {
    config,
    fetchImpl: mockFetch({ debug: goodDebug, me }),
  });
  assert.equal(p.facebookId, '999');
  assert.equal(p.email, null);
  assert.equal(p.emailVerified, false);
  assert.equal(p.fullName, 'No Email');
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

const codeConfig = { ...config, clientOrigins: ['https://pathshala-cbs.pages.dev', 'http://localhost:5173'] };
const goodRedirect = 'https://pathshala-cbs.pages.dev/auth/facebook/callback';

function mockCodeFetch({ exchange, debug = goodDebug, me = goodMe, seen }) {
  return async (url) => {
    seen?.push(url);
    const body = url.includes('/oauth/access_token')
      ? exchange
      : url.includes('debug_token')
        ? debug
        : me;
    return { ok: Boolean(body?.access_token || body?.data || body?.id), json: async () => body };
  };
}

test('facebookCodeAuthSchema requires code + redirectUri', () => {
  assert.equal(facebookCodeAuthSchema.safeParse({ code: 'x'.repeat(30), redirectUri: goodRedirect }).success, true);
  assert.equal(facebookCodeAuthSchema.safeParse({ code: 'x'.repeat(30) }).success, false);
  assert.equal(facebookCodeAuthSchema.safeParse({ redirectUri: goodRedirect }).success, false);
});

test('redirect URI must be the callback path on a client origin', () => {
  assert.equal(assertFacebookRedirectUri(goodRedirect, codeConfig), goodRedirect);
  for (const bad of [
    'https://evil.example.com/auth/facebook/callback',
    'https://pathshala-cbs.pages.dev/login',
    'https://pathshala-cbs.pages.dev/auth/facebook/callback?x=1',
    'not-a-url',
  ]) {
    assert.throws(() => assertFacebookRedirectUri(bad, codeConfig), (e) => e.statusCode === 400);
  }
});

test('code exchange returns verified profile, secret only server-side', async () => {
  const seen = [];
  const p = await exchangeFacebookCode('the-code', goodRedirect, {
    config: codeConfig,
    fetchImpl: mockCodeFetch({ exchange: { access_token: 'user-token', token_type: 'bearer' }, seen }),
  });
  assert.equal(p.facebookId, '999');
  assert.equal(p.email, 'reader@example.com');
  const exchangeUrl = new URL(seen[0]);
  assert.equal(exchangeUrl.pathname, '/v21.0/oauth/access_token');
  assert.equal(exchangeUrl.searchParams.get('client_id'), '12345');
  assert.equal(exchangeUrl.searchParams.get('redirect_uri'), goodRedirect);
  assert.equal(exchangeUrl.searchParams.get('code'), 'the-code');
});

test('invalid/expired code is 401, missing config is 503', async () => {
  await assert.rejects(
    exchangeFacebookCode('bad', goodRedirect, {
      config: codeConfig,
      fetchImpl: mockCodeFetch({ exchange: { error: { message: 'Invalid code' } } }),
    }),
    (e) => e.statusCode === 401 && e.code === 'INVALID_FACEBOOK_CODE'
  );
  await assert.rejects(
    exchangeFacebookCode('x', goodRedirect, { config: {}, fetchImpl: mockCodeFetch({}) }),
    (e) => e.statusCode === 503 && e.code === 'FACEBOOK_AUTH_NOT_CONFIGURED'
  );
});

test('POST /auth/facebook/code without config returns 503', async () => {
  const { startTestServer } = await import('./helpers.js');
  const srv = await startTestServer();
  try {
    const res = await fetch(`${srv.baseUrl}/api/v1/auth/facebook/code`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code: 'x'.repeat(40), redirectUri: goodRedirect }),
    });
    assert.equal(res.status, 503);
  } finally {
    await srv.close();
  }
});
