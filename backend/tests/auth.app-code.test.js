import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv();

const { authService } = await import('../src/services/auth.service.js');
const { AppAuthCode } = await import('../src/models/AppAuthCode.js');
const { userRepository } = await import('../src/repositories/user.repository.js');
const { sessionRepository } = await import('../src/repositories/session.repository.js');
const { sha256 } = await import('../src/utils/crypto.js');

const baseUser = {
  _id: '507f1f77bcf86cd799439011',
  fullName: 'App User',
  username: 'appuser',
  role: 'member',
  status: 'active',
  onboardingCompleted: true,
};

function challengeOf(verifier) {
  return crypto.createHash('sha256').update(verifier).digest('base64url');
}

async function withPatched(patches, fn) {
  const originals = [];
  for (const [obj, methods] of patches) {
    for (const [name, impl] of Object.entries(methods)) {
      originals.push([obj, name, obj[name]]);
      obj[name] = impl;
    }
  }
  try {
    return await fn();
  } finally {
    for (const [obj, name, orig] of originals.reverse()) obj[name] = orig;
  }
}

test('app auth code: create stores only the hash, exchange issues a session once', async () => {
  const verifier = crypto.randomBytes(32).toString('base64url');
  let stored;
  await withPatched(
    [
      [AppAuthCode, {
        create: async (doc) => { stored = doc; return doc; },
        findOneAndUpdate: async (filter, update) => {
          // Emulate the atomic claim against the stored document.
          if (
            stored &&
            !stored.usedAt &&
            filter.codeHash === stored.codeHash &&
            filter.codeChallenge === stored.codeChallenge &&
            stored.expiresAt > new Date()
          ) {
            stored.usedAt = update.$set.usedAt;
            return { ...stored };
          }
          return null;
        },
      }],
      [userRepository, {
        findByIdPublic: async () => ({ ...baseUser }),
        updateLastSeen: async () => {},
      }],
      [sessionRepository, { create: async () => ({}) }],
    ],
    async () => {
      const { code, expiresInSeconds } = await authService.createAppAuthCode(
        baseUser._id,
        challengeOf(verifier)
      );
      assert.equal(expiresInSeconds, 120);
      assert.equal(stored.codeHash, sha256(code), 'raw code must never be stored');
      assert.equal(stored.codeChallenge, challengeOf(verifier));

      const result = await authService.exchangeAppAuthCode({
        code,
        codeVerifier: verifier,
        userAgent: 'test',
        ipAddress: '',
      });
      assert.equal(result.user.username, 'appuser');
      assert.ok(result.tokens.accessToken);
      assert.ok(result.tokens.refreshToken);

      // Replay of the same code must fail (single use).
      await assert.rejects(
        authService.exchangeAppAuthCode({ code, codeVerifier: verifier, userAgent: '', ipAddress: '' }),
        /invalid or expired/
      );
    }
  );
});

test('app auth code: wrong verifier (intercepted deep link) is rejected', async () => {
  const verifier = crypto.randomBytes(32).toString('base64url');
  let stored;
  await withPatched(
    [
      [AppAuthCode, {
        create: async (doc) => { stored = doc; return doc; },
        findOneAndUpdate: async (filter) =>
          filter.codeHash === stored.codeHash && filter.codeChallenge === stored.codeChallenge
            ? { ...stored }
            : null,
      }],
    ],
    async () => {
      const { code } = await authService.createAppAuthCode(baseUser._id, challengeOf(verifier));
      await assert.rejects(
        authService.exchangeAppAuthCode({
          code,
          codeVerifier: crypto.randomBytes(32).toString('base64url'),
          userAgent: '',
          ipAddress: '',
        }),
        /invalid or expired/
      );
    }
  );
});
