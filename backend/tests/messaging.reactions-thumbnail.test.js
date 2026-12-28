import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv({
  GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
  GOOGLE_REDIRECT_URI: 'http://localhost:5000/api/v1/storage/google/callback',
});

test('listMessages hydration attaches persisted reactions per message', async () => {
  const { attachMessageReactions } = await import('../src/services/messaging.service.js');
  const items = [{ _id: 'm1' }, { _id: 'm2' }];
  const rows = [
    { messageId: 'm1', userId: 'u1', emoji: '❤️' },
    { messageId: 'm1', userId: 'u2', emoji: '😂' },
  ];
  const out = attachMessageReactions(items, rows);
  assert.deepEqual(out[0].reactions, [
    { emoji: '❤️', by: 'u1' },
    { emoji: '😂', by: 'u2' },
  ]);
  assert.deepEqual(out[1].reactions, []);
});

test('video access returns Drive thumbnail + direct Google stream (no Render proxy)', async () => {
  const { GoogleDriveStorageProvider } = await import(
    '../src/integrations/storage/GoogleDriveStorageProvider.js'
  );
  const provider = new GoogleDriveStorageProvider();
  provider.getFileMetadata = async () => ({
    id: 'vid-1', name: 'clip.mp4', mimeType: 'video/mp4', size: '999', trashed: false,
    thumbnailLink: 'https://lh3.googleusercontent.com/abc=s220',
    videoMediaMetadata: { durationMillis: '65000' },
  });
  const access = await provider.getAuthorizedFileAccess({
    accessToken: 'owner-tok', providerFileId: 'vid-1', ownAccessToken: 'own-tok',
  });
  assert.equal(access.thumbnailUrl, 'https://lh3.googleusercontent.com/abc=s640');
  assert.equal(access.durationMillis, 65000);
  assert.equal(access.streamUrl, 'https://www.googleapis.com/drive/v3/files/vid-1?alt=media');
  assert.ok(!access.streamUrl.includes('onrender.com'));
});
