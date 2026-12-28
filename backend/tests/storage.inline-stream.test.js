import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv({
  GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'test-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:5000/api/v1/storage/google/callback',
});

test('file access returns direct Google stream URL with OWN token only (no server proxy)', async () => {
  const { GoogleDriveStorageProvider } = await import(
    '../src/integrations/storage/GoogleDriveStorageProvider.js'
  );
  const provider = new GoogleDriveStorageProvider();
  provider.getFileMetadata = async () => ({
    id: 'drive-file-123', name: 'voice.webm', mimeType: 'audio/webm', size: '12345', trashed: false,
  });
  const access = await provider.getAuthorizedFileAccess({
    accessToken: 'owner-token-must-not-leak', providerFileId: 'drive-file-123',
    ownAccessToken: 'requester-own-token',
  });
  assert.equal(
    access.streamUrl,
    'https://www.googleapis.com/drive/v3/files/drive-file-123?alt=media'
  );
  assert.equal(access.accessToken, 'requester-own-token');
  assert.notEqual(access.accessToken, 'owner-token-must-not-leak');
  assert.ok(access.authorizedViewUrl.includes('drive.google.com'));
  assert.equal(access.isPublic, false);
});

test('file access route requires auth (participant check inside service)', async () => {
  const { createApp } = await import('../src/app.js');
  const server = createApp().listen(0);
  try {
    const res = await fetch(
      `http://127.0.0.1:${server.address().port}/api/v1/storage/files/507f1f77bcf86cd799439011/access`
    );
    assert.equal(res.status, 401);
  } finally {
    server.close();
  }
});
