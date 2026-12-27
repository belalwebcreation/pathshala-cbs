import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv({
  GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'test-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:5000/api/v1/storage/google/callback',
});

test('auto-clean mode validation and own-files-only filter', async () => {
  const { storageService } = await import('../src/services/storage.service.js');
  await assert.rejects(() => storageService.updateAutoClean('507f1f77bcf86cd799439011', 'monthly'),
    (err) => err.code === 'INVALID_AUTO_CLEAN_MODE');

  const { StorageFile } = await import('../src/models/StorageFile.js');
  const originalFind = StorageFile.find;
  let seenFilter = null;
  StorageFile.find = (filter) => { seenFilter = filter; return Promise.resolve([]); };
  try {
    const result = await storageService.cleanOwnMessengerFiles('507f1f77bcf86cd799439011', { olderThanDays: 7 });
    assert.equal(result.deletedCount, 0);
    assert.equal(String(seenFilter.ownerId), '507f1f77bcf86cd799439011');
    assert.equal(seenFilter.provider, 'google_drive');
    assert.equal(seenFilter.status, 'active');
    assert.ok(seenFilter.createdAt.$lt instanceof Date);
    const ageDays = (Date.now() - seenFilter.createdAt.$lt.getTime()) / 86400000;
    assert.ok(ageDays > 6.9 && ageDays < 7.1);
  } finally { StorageFile.find = originalFind; }
});

test('auto-clean routes are auth-gated', async () => {
  const { createApp } = await import('../src/app.js');
  const app = createApp();
  const server = app.listen(0);
  try {
    const { port } = server.address();
    for (const [method, path] of [['GET','/api/v1/storage/auto-clean'],['PATCH','/api/v1/storage/auto-clean'],['POST','/api/v1/storage/auto-clean/run']]) {
      const res = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'content-type': 'application/json' }, body: method === 'GET' ? undefined : '{}' });
      assert.equal(res.status, 401, `${method} ${path}`);
    }
  } finally { server.close(); }
});
