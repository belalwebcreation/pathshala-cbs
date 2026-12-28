import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv({
  GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'test-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:5000/api/v1/storage/google/callback',
});

const OWNER = '507f1f77bcf86cd799439011';
const CONV = '507f1f77bcf86cd799439014';
const ROW_A = '507f1f77bcf86cd799439015';
const ROW_B = '507f1f77bcf86cd799439016';

function patcher() {
  const undo = [];
  return {
    set(obj, key, value) { undo.push([obj, key, obj[key]]); obj[key] = value; },
    restore() { for (const [obj, key, value] of undo.reverse()) obj[key] = value; },
  };
}

async function load() {
  const [
    { storageService, revokeLinkAccess },
    { getStorageProvider },
    { ConnectedStorageAccount },
    { MessageAttachment },
    { StorageFile },
    { StorageOperationLog },
    { StoragePermission },
    { encryptSecret },
  ] = await Promise.all([
    import('../src/services/storage.service.js'),
    import('../src/integrations/storage/storageFactory.js'),
    import('../src/models/ConnectedStorageAccount.js'),
    import('../src/models/MessageAttachment.js'),
    import('../src/models/StorageFile.js'),
    import('../src/models/StorageOperationLog.js'),
    import('../src/models/StoragePermission.js'),
    import('../src/utils/tokenCipher.js'),
  ]);
  return {
    storageService, revokeLinkAccess, drive: getStorageProvider('google_drive'),
    ConnectedStorageAccount, MessageAttachment, StorageFile,
    StorageOperationLog, StoragePermission, encryptSecret,
  };
}

function mockOwner(p, m) {
  p.set(m.ConnectedStorageAccount, 'findOne', () => ({
    select: async () => ({
      status: 'connected',
      encryptedAccessToken: m.encryptSecret('owner-token'),
      encryptedRefreshToken: '',
      tokenExpiresAt: new Date(Date.now() + 3600 * 1000),
    }),
  }));
  p.set(m.StorageOperationLog, 'create', async () => ({}));
}

const row = (id, extra = {}) => ({
  _id: id, ownerId: OWNER, conversationId: CONV, provider: 'google_drive',
  providerFileId: 'drive-shared', status: 'active', sizeBytes: 100,
  referenceCount: 1, linkPermissionId: 'perm-1', linkAccessGrantedAt: new Date(),
  save: async () => {}, ...extra,
});

test('safeDelete: forwarded sibling active -> row deleted, Drive file kept', async () => {
  const m = await load(); const p = patcher();
  const file = row(ROW_A);
  let driveDeletes = 0; let revokes = 0; let seenFilter = null;
  mockOwner(p, m);
  p.set(m.StorageFile, 'findById', async () => file);
  p.set(m.StorageFile, 'countDocuments', async (filter) => { seenFilter = filter; return 1; });
  p.set(m.drive, 'deleteFile', async () => { driveDeletes += 1; });
  p.set(m.drive, 'revokeLinkAccess', async () => { revokes += 1; return { revoked: true }; });
  try {
    const result = await m.storageService.safeDeleteFile({ fileId: ROW_A, requesterId: OWNER });
    assert.equal(result.deleted, true);
    assert.equal(result.driveFileKept, true);
    assert.equal(result.sharedRows, 1);
    assert.equal(driveDeletes, 0);
    assert.equal(revokes, 0);
    assert.equal(file.status, 'deleted');
    assert.equal(file.linkPermissionId, null);
    assert.equal(seenFilter.providerFileId, 'drive-shared');
    assert.equal(seenFilter.status, 'active');
    assert.deepEqual(seenFilter._id.$nin.map(String), [ROW_A]);
  } finally { p.restore(); }
});

test('cleanOwnMessengerFiles: shared outside batch kept; batch-mates delete Drive once', async () => {
  const m = await load(); const p = patcher();
  let driveDeletes = 0;
  mockOwner(p, m);
  p.set(m.ConnectedStorageAccount, 'updateOne', async () => ({}));
  p.set(m.MessageAttachment, 'updateMany', async () => ({}));
  p.set(m.StoragePermission, 'updateMany', async () => ({}));
  p.set(m.drive, 'deleteFile', async () => { driveDeletes += 1; return { deleted: true }; });
  p.set(m.drive, 'revokeLinkAccess', async () => ({ revoked: true }));
  try {
    // One row in batch, forwarded copy active in another chat.
    const a = row(ROW_A);
    p.set(m.StorageFile, 'find', async () => [a]);
    p.set(m.StorageFile, 'countDocuments', async () => 1);
    let result = await m.storageService.cleanOwnMessengerFiles(OWNER);
    assert.equal(result.deletedCount, 1);
    assert.equal(result.freedBytes, 0); // Drive file kept for other chat
    assert.equal(driveDeletes, 0);
    assert.equal(a.status, 'deleted');

    // Both rows in batch, nothing outside: Drive deleted exactly once,
    // bytes freed once, both rows marked deleted.
    const b1 = row(ROW_A); const b2 = row(ROW_B, { linkPermissionId: null, linkAccessGrantedAt: null });
    p.set(m.StorageFile, 'find', async () => [b1, b2]);
    p.set(m.StorageFile, 'countDocuments', async (filter) => {
      assert.deepEqual(filter._id.$nin.map(String).sort(), [ROW_A, ROW_B].sort());
      return 0;
    });
    result = await m.storageService.cleanOwnMessengerFiles(OWNER);
    assert.equal(result.deletedCount, 2);
    assert.equal(result.freedBytes, 100);
    assert.equal(driveDeletes, 1);
    assert.equal(b1.status, 'deleted');
    assert.equal(b2.status, 'deleted');
  } finally { p.restore(); }
});

test('revokeLinkAccess: shared sibling keeps link; last row revokes', async () => {
  const m = await load(); const p = patcher();
  let revokes = 0; let shared = 1;
  mockOwner(p, m);
  p.set(m.StorageFile, 'countDocuments', async () => shared);
  p.set(m.drive, 'revokeLinkAccess', async () => { revokes += 1; return { revoked: true }; });
  try {
    const file = row(ROW_A);
    const kept = await m.revokeLinkAccess(file);
    assert.equal(kept.revoked, false);
    assert.equal(kept.reason, 'shared_provider_file');
    assert.equal(revokes, 0);
    assert.equal(file.linkPermissionId, null); // this row forgets, grant stays

    shared = 0;
    const last = row(ROW_B);
    const gone = await m.revokeLinkAccess(last);
    assert.equal(gone.revoked, true);
    assert.equal(revokes, 1);
  } finally { p.restore(); }
});
