import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv();

const { authService, linkOAuthToExistingAccount, REFRESH_GRACE_MS } =
  await import('../src/services/auth.service.js');
const { userRepository } = await import('../src/repositories/user.repository.js');
const { sessionRepository } = await import('../src/repositories/session.repository.js');
const {
  assertFacebookRedirectUri,
  facebookAppSecretProof,
  verifyFacebookAccessToken,
} = await import('../src/integrations/facebook/facebookAuth.client.js');
const { AUTH_LIMITS, loginRateLimitKey } =
  await import('../src/middlewares/rateLimit.middleware.js');
const { sha256 } = await import('../src/utils/crypto.js');

/** Patch repository methods for one test, always restoring originals. */
async function withPatched(patches, fn) {
  const originals = [];
  for (const [repo, methods] of patches) {
    for (const [name, impl] of Object.entries(methods)) {
      originals.push([repo, name, repo[name]]);
      repo[name] = impl;
    }
  }
  try {
    return await fn();
  } finally {
    for (const [repo, name, orig] of originals.reverse()) repo[name] = orig;
  }
}

const baseUser = {
  _id: '507f1f77bcf86cd799439011',
  fullName: 'Victim User',
  username: 'victim',
  role: 'member',
  status: 'active',
  onboardingCompleted: true,
};

test('pre-account takeover: unverified local + OAuth clears password and sessions', async () => {
  const calls = {};
  const existing = {
    ...baseUser,
    email: 'victim@example.com',
    emailVerified: false,
    authProvider: 'local',
    passwordHash: '$2b$12$attackerhashattackerhashattackerhashattackerha',
  };
  await withPatched(
    [
      [userRepository, {
        linkOAuthAccount: async (id, opts) => { calls.link = { id, opts }; },
      }],
      [sessionRepository, {
        revokeAllForUser: async (id, reason) => { calls.revokeAll = { id, reason }; },
      }],
    ],
    async () => {
      const linked = await linkOAuthToExistingAccount(existing, 'google', 'google-123');
      assert.equal(calls.link.opts.clearPassword, true);
      assert.equal(calls.link.opts.emailVerified, true);
      assert.equal(calls.link.opts.providerField, 'googleId');
      assert.equal(calls.link.opts.providerId, 'google-123');
      assert.equal(calls.link.opts.authProvider, 'google');
      assert.ok(calls.revokeAll, 'attacker sessions must be revoked');
      assert.equal(linked.passwordHash, undefined);
      assert.equal(linked.emailVerified, true);
      assert.equal(linked.googleId, 'google-123');
    }
  );
});

test('verified account linking keeps password, no session revocation', async () => {
  const calls = {};
  const existing = {
    ...baseUser,
    email: 'user@example.com',
    emailVerified: true,
    authProvider: 'local',
    passwordHash: '$2b$12$legithashlegithashlegithashlegithashlegithashle',
  };
  await withPatched(
    [
      [userRepository, {
        linkOAuthAccount: async (id, opts) => { calls.link = opts; },
      }],
      [sessionRepository, {
        revokeAllForUser: async () => { calls.revokeAll = true; },
      }],
    ],
    async () => {
      await linkOAuthToExistingAccount(existing, 'facebook', 'fb-9');
      assert.equal(calls.link.clearPassword, false);
      assert.equal(calls.link.authProvider, undefined);
      assert.equal(calls.revokeAll, undefined);
      assert.ok(existing.passwordHash);
      assert.equal(existing.facebookId, 'fb-9');
    }
  );
});

test('facebook login without email creates hasRealEmail=false placeholder', async () => {
  let created;
  await withPatched(
    [
      [userRepository, {
        findByFacebookId: async () => null,
        isUsernameTaken: async () => false,
        createUser: async (data) => { created = data; return { toObject: () => ({ ...baseUser, ...data }) }; },
        updateLastSeen: async () => {},
      }],
      [sessionRepository, { create: async () => ({}) }],
    ],
    async () => {
      const result = await authService.loginWithFacebookProfile(
        { facebookId: '4242', email: null, emailVerified: false, fullName: 'No Email', avatarUrl: '' },
        { userAgent: 'test', ipAddress: '127.0.0.1' }
      );
      assert.equal(created.email, 'fb_4242@facebook.pathshala.local');
      assert.equal(created.hasRealEmail, false);
      assert.equal(result.user.hasRealEmail, false);
    }
  );
});

test('concurrent refresh: rotated-within-grace token rotates, family survives', async () => {
  const raw = 'concurrent-refresh-token';
  const oldSession = {
    _id: 's1',
    userId: baseUser._id,
    tokenFamily: 'fam-1',
    isRevoked: true,
    revokeReason: 'rotated',
    revokedAt: new Date(Date.now() - 2000),
    expiresAt: new Date(Date.now() + 86400000),
  };
  let familyRevoked = false;
  await withPatched(
    [
      [sessionRepository, {
        claimActiveByTokenHash: async () => null, // lost the atomic race
        findAnyByTokenHash: async () => oldSession,
        findActiveByFamily: async () => ({ _id: 's2', tokenFamily: 'fam-1' }),
        revokeFamily: async () => { familyRevoked = true; },
        create: async () => ({}),
      }],
      [userRepository, { findByIdPublic: async () => ({ ...baseUser }) }],
    ],
    async () => {
      const result = await authService.rotateRefreshToken({
        rawRefreshToken: raw, userAgent: 'tab2', ipAddress: '',
      });
      assert.ok(result.tokens.accessToken);
      assert.ok(result.tokens.refreshToken);
      assert.equal(familyRevoked, false);
    }
  );
  assert.ok(REFRESH_GRACE_MS >= 5000 && REFRESH_GRACE_MS <= 60000);
});

test('refresh reuse after grace window revokes the whole family', async () => {
  const oldSession = {
    _id: 's1',
    userId: baseUser._id,
    tokenFamily: 'fam-2',
    isRevoked: true,
    revokeReason: 'rotated',
    revokedAt: new Date(Date.now() - REFRESH_GRACE_MS - 60000),
    expiresAt: new Date(Date.now() + 86400000),
  };
  let revokedFamily = null;
  await withPatched(
    [
      [sessionRepository, {
        claimActiveByTokenHash: async () => null,
        findAnyByTokenHash: async () => oldSession,
        findActiveByFamily: async () => ({ _id: 's2' }),
        revokeFamily: async (family, reason) => { revokedFamily = { family, reason }; },
      }],
    ],
    async () => {
      await assert.rejects(
        authService.rotateRefreshToken({ rawRefreshToken: 'stolen', userAgent: '', ipAddress: '' }),
        (err) => err.code === "REFRESH_INVALID"
      );
      assert.deepEqual(revokedFamily, { family: 'fam-2', reason: 'reuse' });
    }
  );
});

test('logged-out token is never grace-replayed', async () => {
  const oldSession = {
    _id: 's1',
    userId: baseUser._id,
    tokenFamily: 'fam-3',
    isRevoked: true,
    revokeReason: 'logout',
    revokedAt: new Date(Date.now() - 1000),
    expiresAt: new Date(Date.now() + 86400000),
  };
  await withPatched(
    [
      [sessionRepository, {
        claimActiveByTokenHash: async () => null,
        findAnyByTokenHash: async () => oldSession,
        findActiveByFamily: async () => ({ _id: 's2' }),
        revokeFamily: async () => {},
      }],
    ],
    async () => {
      await assert.rejects(
        authService.rotateRefreshToken({ rawRefreshToken: 'x', userAgent: '', ipAddress: '' }),
        (err) => err.statusCode === 401
      );
    }
  );
});

test('password login for unknown email still runs bcrypt (dummy hash) and 401s', async () => {
  await withPatched(
    [[userRepository, { findByEmailForLogin: async () => null }]],
    async () => {
      const started = Date.now();
      await assert.rejects(
        authService.loginWithPassword({
          email: 'nobody@example.com', password: 'whatever123', userAgent: '', ipAddress: '',
        }),
        (err) => err.statusCode === 401 && err.code === 'INVALID_CREDENTIALS'
      );
      // A real 12-round compare takes well over a few ms; an early return
      // would be ~0ms and leak registration via timing.
      assert.ok(Date.now() - started > 20, 'expected dummy bcrypt compare to run');
    }
  );
});

test('facebook redirect URI fails closed when no origins configured', () => {
  assert.throws(
    () =>
      assertFacebookRedirectUri('https://evil.example.com/auth/facebook/callback', {
        clientOrigins: [],
        CLIENT_URLS: '',
      }),
    (err) => err.statusCode === 400
  );
  const ok = assertFacebookRedirectUri(
    'https://pathshala-cbs.pages.dev/auth/facebook/callback',
    { clientOrigins: ['https://pathshala-cbs.pages.dev'] }
  );
  assert.equal(ok, 'https://pathshala-cbs.pages.dev/auth/facebook/callback');
});

test('facebook Graph calls carry timeout signal and appsecret_proof', async () => {
  const seen = [];
  const fetchImpl = async (url, options) => {
    seen.push({ url: String(url), options });
    if (String(url).includes('/debug_token')) {
      return {
        ok: true,
        json: async () => ({
          data: { is_valid: true, app_id: '111', user_id: '222', expires_at: 4102444800 },
        }),
      };
    }
    return {
      ok: true,
      json: async () => ({ id: '222', name: 'FB User', email: 'fb@example.com' }),
    };
  };
  const profile = await verifyFacebookAccessToken('user-token', {
    fetchImpl,
    config: { FACEBOOK_APP_ID: '111', FACEBOOK_APP_SECRET: 'app-secret' },
  });
  assert.equal(profile.facebookId, '222');
  assert.equal(seen.length, 2);
  for (const call of seen) {
    assert.ok(call.options?.signal instanceof AbortSignal, 'timeout signal required');
  }
  const meCall = seen.find((c) => c.url.includes('/me?'));
  const expectedProof = crypto
    .createHmac('sha256', 'app-secret')
    .update('user-token')
    .digest('hex');
  assert.equal(facebookAppSecretProof('user-token', 'app-secret'), expectedProof);
  assert.ok(meCall.url.includes(`appsecret_proof=${expectedProof}`));
});

test('rate limits: refresh generous, login keyed by IP+email', () => {
  assert.ok(AUTH_LIMITS.refresh.max >= 300);
  assert.ok(AUTH_LIMITS.login.max <= 20);
  const keyA = loginRateLimitKey({ ip: '203.0.113.7', body: { email: ' A@Example.com ' } });
  const keyB = loginRateLimitKey({ ip: '203.0.113.7', body: { email: 'b@example.com' } });
  assert.ok(keyA.endsWith(':a@example.com'));
  assert.notEqual(keyA, keyB);
});

test('logoutAll revokes all sessions; listSessions hides hashes, marks current', async () => {
  const rawCurrent = 'current-refresh-token';
  await withPatched(
    [
      [sessionRepository, {
        revokeAllForUser: async (userId, reason) => {
          assert.equal(reason, 'logout_all');
          return { modifiedCount: 3 };
        },
        listActiveForUser: async () => [
          {
            _id: 's1', userAgent: 'Chrome', ipAddress: '1.2.3.4',
            createdAt: new Date(), expiresAt: new Date(),
            refreshTokenHash: sha256(rawCurrent),
          },
          {
            _id: 's2', userAgent: 'Phone', ipAddress: '5.6.7.8',
            createdAt: new Date(), expiresAt: new Date(),
            refreshTokenHash: sha256('other-token'),
          },
        ],
      }],
    ],
    async () => {
      assert.deepEqual(await authService.logoutAll(baseUser._id), { revokedCount: 3 });
      const sessions = await authService.listSessions(baseUser._id, rawCurrent);
      assert.equal(sessions.length, 2);
      assert.equal(sessions[0].isCurrent, true);
      assert.equal(sessions[1].isCurrent, false);
      assert.ok(!('refreshTokenHash' in sessions[0]));
    }
  );
});

test('sessions isCurrent: refresh token accepted from header/body fallback', async () => {
  const { getRawRefreshToken } = await import('../src/controllers/auth.controller.js');
  const { COOKIE_NAMES } = await import('../src/constants/index.js');
  assert.equal(getRawRefreshToken({ headers: { 'x-refresh-token': 'hdr' }, cookies: {} }), 'hdr');
  assert.equal(getRawRefreshToken({ body: { refreshToken: 'body' }, headers: {}, cookies: {} }), 'body');
  assert.equal(
    getRawRefreshToken({ headers: {}, cookies: { [COOKIE_NAMES.REFRESH_TOKEN]: 'cookie' } }),
    'cookie'
  );
  assert.equal(getRawRefreshToken({ headers: {}, cookies: {} }), '');
});

test('rotate micro-race: successor appearing on retry prevents family revoke', async () => {
  const oldSession = {
    _id: 's1', userId: baseUser._id, tokenFamily: 'fam-race',
    isRevoked: true, revokeReason: 'rotated',
    revokedAt: new Date(Date.now() - 500),
    expiresAt: new Date(Date.now() + 86400000),
  };
  let lookups = 0;
  let familyRevoked = false;
  await withPatched(
    [
      [sessionRepository, {
        claimActiveByTokenHash: async () => null,
        findAnyByTokenHash: async () => oldSession,
        findActiveByFamily: async () => (++lookups >= 3 ? { _id: 's2', tokenFamily: 'fam-race' } : null),
        revokeFamily: async () => { familyRevoked = true; },
        create: async () => ({}),
      }],
      [userRepository, { findByIdPublic: async () => ({ ...baseUser }) }],
    ],
    async () => {
      const result = await authService.rotateRefreshToken({
        rawRefreshToken: 'race-token', userAgent: 'tab2', ipAddress: '',
      });
      assert.ok(result.tokens.refreshToken);
      assert.equal(familyRevoked, false);
      assert.ok(lookups >= 3);
    }
  );
});
