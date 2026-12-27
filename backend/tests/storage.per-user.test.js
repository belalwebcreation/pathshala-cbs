import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv({
  GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'test-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:5000/api/v1/storage/google/callback',
});

const USER_A = '507f1f77bcf86cd799439011';
const USER_B = '507f1f77bcf86cd799439012';

test('two users have separate Drive status; connect URL binds state to user and forces account chooser', async () => {
  const { ConnectedStorageAccount } = await import('../src/models/ConnectedStorageAccount.js');
  const { storageService } = await import('../src/services/storage.service.js');

  const originalFindOne = ConnectedStorageAccount.findOne;
  ConnectedStorageAccount.findOne = (query) => ({
    select: () => ({
      lean: async () =>
        String(query.userId) === USER_A
          ? {
              status: 'connected',
              scope: 'https://www.googleapis.com/auth/drive.file',
              quotaUsedBytes: 10,
              quotaLimitBytes: 100,
              lastCheckedAt: new Date(),
              accountEmailHint: 'a@example.com',
            }
          : null,
    }),
  });
  try {
    const a = await storageService.getGoogleStatus(USER_A);
    const b = await storageService.getGoogleStatus(USER_B);
    assert.equal(a.connected, true);
    assert.equal(a.accountEmailHint, 'a@example.com');
    assert.equal(b.connected, false);
    assert.equal(b.status, 'disconnected');
  } finally {
    ConnectedStorageAccount.findOne = originalFindOne;
  }

  const urlA = new URL(storageService.createGoogleConnectUrl(USER_A).url);
  const urlB = new URL(storageService.createGoogleConnectUrl(USER_B).url);
  assert.match(urlA.searchParams.get('prompt') || '', /select_account/);
  assert.match(urlA.searchParams.get('prompt') || '', /consent/);
  const stateA = JSON.parse(
    Buffer.from(urlA.searchParams.get('state').split('.')[1], 'base64url').toString()
  );
  const stateB = JSON.parse(
    Buffer.from(urlB.searchParams.get('state').split('.')[1], 'base64url').toString()
  );
  assert.equal(stateA.sub, USER_A);
  assert.equal(stateB.sub, USER_B);
  assert.equal(stateA.purpose, 'drive_oauth');
});
