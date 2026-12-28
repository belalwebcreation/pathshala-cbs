import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv({
  GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'test-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:5000/api/v1/storage/google/callback',
});

const OWNER = '507f1f77bcf86cd799439011';
const REQUESTER = '507f1f77bcf86cd799439012';
const OTHER_OWNER = '507f1f77bcf86cd799439013';
const CONV = '507f1f77bcf86cd799439014';
const FILE = '507f1f77bcf86cd799439015';

/** Monkey-patch helper: records originals and restores them all. */
function patcher() {
  const undo = [];
  return {
    set(obj, key, value) {
      undo.push([obj, key, obj[key]]);
      obj[key] = value;
    },
    restore() {
      for (const [obj, key, value] of undo.reverse()) obj[key] = value;
    },
  };
}

async function load() {
  const [
    { storageService, revokeLinkAccess, revokeLinkAccessForConversationUser, revokeLinkAccessBetweenUsers },
    { getStorageProvider },
    { GoogleDriveStorageProvider },
    { ConnectedStorageAccount },
    { Conversation },
    { ConversationParticipant },
    { MessageAttachment },
    { StorageFile },
    { StorageOperationLog },
    { StoragePermission },
    { User },
    { encryptSecret },
  ] = await Promise.all([
    import('../src/services/storage.service.js'),
    import('../src/integrations/storage/storageFactory.js'),
    import('../src/integrations/storage/GoogleDriveStorageProvider.js'),
    import('../src/models/ConnectedStorageAccount.js'),
    import('../src/models/Conversation.js'),
    import('../src/models/ConversationParticipant.js'),
    import('../src/models/MessageAttachment.js'),
    import('../src/models/StorageFile.js'),
    import('../src/models/StorageOperationLog.js'),
    import('../src/models/StoragePermission.js'),
    import('../src/models/User.js'),
    import('../src/utils/tokenCipher.js'),
  ]);
  return {
    storageService, revokeLinkAccess, revokeLinkAccessForConversationUser,
    revokeLinkAccessBetweenUsers, drive: getStorageProvider('google_drive'),
    GoogleDriveStorageProvider, ConnectedStorageAccount, Conversation,
    ConversationParticipant, MessageAttachment, StorageFile,
    StorageOperationLog, StoragePermission, User, encryptSecret,
  };
}

/** Connected-account mock: userId -> plaintext token (null = not connected). */
function mockAccounts(p, m, tokensByUser) {
  p.set(m.ConnectedStorageAccount, 'findOne', ({ userId }) => ({
    select: async () => {
      const token = tokensByUser[String(userId)];
      if (!token) return null;
      return {
        status: 'connected',
        encryptedAccessToken: m.encryptSecret(token),
        encryptedRefreshToken: '',
        tokenExpiresAt: new Date(Date.now() + 3600 * 1000),
      };
    },
  }));
}

test('provider: shareAnyoneWithLink returns permission id; revokeLinkAccess deletes it (legacy: discovers anyone grant)', async () => {
  const m = await load();
  const p = patcher();
  const calls = [];
  const responses = [
    { ok: true, status: 200, body: { id: 'perm-anyone', type: 'anyone', role: 'reader' } },
    { ok: true, status: 204, body: {} },
    {
      ok: true, status: 200,
      body: { permissions: [{ id: 'perm-user', type: 'user' }, { id: 'perm-legacy', type: 'anyone' }] },
    },
    { ok: true, status: 204, body: {} },
  ];
  p.set(globalThis, 'fetch', async (url, options = {}) => {
    calls.push({ url: String(url), method: options.method || 'GET', headers: options.headers || {} });
    const next = responses.shift();
    return { ok: next.ok, status: next.status, json: async () => next.body };
  });
  try {
    const provider = new m.GoogleDriveStorageProvider();
    const shared = await provider.shareAnyoneWithLink({
      accessToken: 'owner-token', providerFileId: 'drive-1',
    });
    assert.equal(shared.permissionId, 'perm-anyone');
    assert.equal(shared.id, 'perm-anyone');

    const revoked = await provider.revokeLinkAccess({
      accessToken: 'owner-token', providerFileId: 'drive-1', permissionId: 'perm-anyone',
    });
    assert.equal(revoked.revoked, true);
    assert.equal(calls[1].method, 'DELETE');
    assert.ok(calls[1].url.endsWith('/files/drive-1/permissions/perm-anyone'));
    assert.equal(calls[1].headers.Authorization, 'Bearer owner-token');

    // Legacy file: no saved id -> list, delete ONLY the anyone grant.
    const legacy = await provider.revokeLinkAccess({
      accessToken: 'owner-token', providerFileId: 'drive-2', permissionId: null,
    });
    assert.deepEqual(legacy.permissionIds, ['perm-legacy']);
    assert.equal(calls.length, 4);
    assert.ok(calls[3].url.endsWith('/files/drive-2/permissions/perm-legacy'));

    // Access modes: own token vs anyone-with-link (no token at all).
    provider.getFileMetadata = async () => ({
      id: 'drive-1', name: 'v.mp4', mimeType: 'video/mp4', size: '10', trashed: false,
    });
    const own = await provider.getAuthorizedFileAccess({
      accessToken: 'owner-token', providerFileId: 'drive-1', ownAccessToken: 'requester-token',
    });
    assert.equal(own.accessMode, 'own_google_account');
    assert.equal(own.accessToken, 'requester-token');
    const link = await provider.getAuthorizedFileAccess({
      accessToken: 'owner-token', providerFileId: 'drive-1', linkAccess: true,
    });
    assert.equal(link.accessMode, 'anyone_with_link');
    assert.equal(link.accessToken, null);
    assert.ok(!JSON.stringify(link).includes('owner-token'));
  } finally {
    p.restore();
  }
});

test('link fallback persists linkPermissionId before returning access; no owner token / permission id leaks', async () => {
  const m = await load();
  const p = patcher();
  const file = {
    _id: FILE, ownerId: OWNER, conversationId: CONV, provider: 'google_drive',
    providerFileId: 'drive-1', status: 'active',
    linkAccessGrantedAt: null, linkPermissionId: null,
  };
  let shareCalls = 0;
  let updateSet = null;
  mockAccounts(p, m, { [OWNER]: 'owner-secret-token' }); // requester: no Drive
  p.set(m.StorageFile, 'findOne', () => ({ lean: async () => file }));
  p.set(m.StorageFile, 'updateOne', async (_filter, update) => {
    updateSet = update.$set;
    Object.assign(file, update.$set); // simulate DB write
    return { modifiedCount: 1 };
  });
  p.set(m.ConversationParticipant, 'exists', async () => true);
  p.set(m.User, 'findById', () => ({
    select: () => ({ lean: async () => ({ authProvider: 'email', emailVerified: false }) }),
  }));
  p.set(m.StorageOperationLog, 'create', async () => ({}));
  p.set(m.drive, 'getFileMetadata', async () => ({
    id: 'drive-1', name: 'voice.webm', mimeType: 'audio/webm', size: '123', trashed: false,
  }));
  p.set(m.drive, 'shareAnyoneWithLink', async ({ accessToken }) => {
    shareCalls += 1;
    assert.equal(accessToken, 'owner-secret-token'); // owner token: server-side only
    return { permissionId: 'perm-123', id: 'perm-123', role: 'reader' };
  });
  try {
    const access = await m.storageService.getAuthorizedFileAccess({
      fileId: FILE, requesterId: REQUESTER,
    });
    assert.equal(access.accessMode, 'anyone_with_link');
    assert.equal(access.accessToken, null);
    assert.ok(access.streamUrl.includes('drive.usercontent.google.com'));
    assert.ok(!JSON.stringify(access).includes('owner-secret-token'));
    assert.ok(!JSON.stringify(access).includes('perm-123'));
    assert.equal(updateSet.linkPermissionId, 'perm-123');
    assert.ok(updateSet.linkAccessGrantedAt instanceof Date);

    // Saved id present: a second access must not re-share.
    await m.storageService.getAuthorizedFileAccess({ fileId: FILE, requesterId: REQUESTER });
    assert.equal(shareCalls, 1);
  } finally {
    p.restore();
  }
});

test('revokeLinkAccess(file): revokes with owner token, clears + persists; no-op when never link-shared', async () => {
  const m = await load();
  const p = patcher();
  const revokeArgs = [];
  const updates = [];
  mockAccounts(p, m, { [OWNER]: 'owner-secret-token' });
  p.set(m.StorageFile, 'countDocuments', async () => 0); // no forwarded sibling rows
  p.set(m.StorageFile, 'updateOne', async (filter, update) => {
    updates.push({ filter, update });
    return { modifiedCount: 1 };
  });
  p.set(m.drive, 'revokeLinkAccess', async (args) => {
    revokeArgs.push(args);
    return { revoked: true, permissionIds: [args.permissionId || 'perm-legacy'] };
  });
  try {
    const file = {
      _id: FILE, ownerId: OWNER, provider: 'google_drive', providerFileId: 'drive-1',
      linkPermissionId: 'perm-123', linkAccessGrantedAt: new Date(),
    };
    const result = await m.revokeLinkAccess(file);
    assert.equal(result.revoked, true);
    assert.equal(revokeArgs[0].accessToken, 'owner-secret-token');
    assert.equal(revokeArgs[0].permissionId, 'perm-123');
    assert.equal(file.linkPermissionId, null);
    assert.equal(file.linkAccessGrantedAt, null);
    assert.deepEqual(updates[0].update.$set, { linkPermissionId: null, linkAccessGrantedAt: null });

    const neverShared = {
      _id: FILE, ownerId: OWNER, provider: 'google_drive', providerFileId: 'drive-9',
      linkPermissionId: null, linkAccessGrantedAt: null,
    };
    assert.equal((await m.revokeLinkAccess(neverShared)).revoked, false);
    assert.equal(revokeArgs.length, 1); // provider untouched

    // Legacy: granted before the id was saved -> discovery path (id null).
    const legacy = {
      _id: FILE, ownerId: OWNER, provider: 'google_drive', providerFileId: 'drive-2',
      linkPermissionId: null, linkAccessGrantedAt: new Date(),
    };
    assert.equal((await m.revokeLinkAccess(legacy)).revoked, true);
    assert.equal(revokeArgs[1].permissionId, null);
    assert.equal(legacy.linkAccessGrantedAt, null);
  } finally {
    p.restore();
  }
});

test('revokeLinkAccessForConversationUser: conversation-wide, per-owner tokens, failures counted not thrown', async () => {
  const m = await load();
  const p = patcher();
  const doc = (ownerId, providerFileId, linkPermissionId) => ({
    _id: FILE, ownerId, conversationId: CONV, provider: 'google_drive',
    providerFileId, status: 'active', linkPermissionId,
    linkAccessGrantedAt: new Date(), save: async () => {},
  });
  const files = [
    doc(OWNER, 'drive-1', 'perm-1'),
    doc(OTHER_OWNER, 'drive-2', null), // legacy grant
    doc(REQUESTER, 'drive-3', 'perm-3'), // owner Drive disconnected -> fails
  ];
  let seenFilter = null;
  let seenDirectKey = null;
  mockAccounts(p, m, { [OWNER]: 'owner-token', [OTHER_OWNER]: 'other-token' });
  p.set(m.StorageFile, 'countDocuments', async () => 0); // no forwarded sibling rows
  p.set(m.StorageFile, 'find', async (filter) => { seenFilter = filter; return files; });
  p.set(m.drive, 'revokeLinkAccess', async () => ({ revoked: true, permissionIds: [] }));
  p.set(m.Conversation, 'findOne', ({ directKey }) => {
    seenDirectKey = directKey;
    return { select: () => ({ lean: async () => ({ _id: CONV }) }) };
  });
  try {
    const result = await m.revokeLinkAccessForConversationUser(CONV, REQUESTER);
    assert.equal(result.fileCount, 3);
    assert.equal(result.revokedCount, 2);
    assert.equal(result.failedCount, 1);
    assert.equal(result.conversationId, CONV);
    assert.equal(result.userId, REQUESTER);
    assert.equal(String(seenFilter.conversationId), CONV);
    assert.equal(seenFilter.status, 'active');
    assert.ok(Array.isArray(seenFilter.$or));
    assert.equal(files[0].linkPermissionId, null);
    assert.equal(files[2].linkPermissionId, 'perm-3'); // kept for retry

    // Block/unfollow form: user pair -> private conversation lookup.
    p.set(m.StorageFile, 'find', async () => []);
    const between = await m.revokeLinkAccessBetweenUsers(REQUESTER, OWNER);
    assert.equal(between.fileCount, 0);
    assert.equal(seenDirectKey, [OWNER, REQUESTER].sort().join(':'));
  } finally {
    p.restore();
  }
});

test('auto-clean revokes anyone-link before deleting the file', async () => {
  const m = await load();
  const p = patcher();
  const order = [];
  const file = {
    _id: FILE, ownerId: OWNER, conversationId: CONV, provider: 'google_drive',
    providerFileId: 'drive-1', status: 'active', sizeBytes: 100, referenceCount: 1,
    linkPermissionId: 'perm-123', linkAccessGrantedAt: new Date(), save: async () => {},
  };
  mockAccounts(p, m, { [OWNER]: 'owner-token' });
  p.set(m.StorageFile, 'find', async () => [file]);
  p.set(m.StorageFile, 'countDocuments', async () => 0); // no forwarded sibling rows
  p.set(m.ConnectedStorageAccount, 'updateOne', async () => ({}));
  p.set(m.MessageAttachment, 'updateMany', async () => ({}));
  p.set(m.StoragePermission, 'updateMany', async () => ({}));
  p.set(m.StorageOperationLog, 'create', async () => ({}));
  p.set(m.drive, 'revokeLinkAccess', async () => { order.push('revoke'); return { revoked: true }; });
  p.set(m.drive, 'deleteFile', async () => { order.push('delete'); return { deleted: true }; });
  try {
    const result = await m.storageService.cleanOwnMessengerFiles(OWNER);
    assert.equal(result.deletedCount, 1);
    assert.deepEqual(order, ['revoke', 'delete']);
    assert.equal(file.status, 'deleted');
    assert.equal(file.linkPermissionId, null);
    assert.equal(file.linkAccessGrantedAt, null);
  } finally {
    p.restore();
  }
});

test('safeDelete revokes anyone-link before delete; shared reference keeps the link', async () => {
  const m = await load();
  const p = patcher();
  const order = [];
  const file = {
    _id: FILE, ownerId: OWNER, provider: 'google_drive', providerFileId: 'drive-1',
    status: 'active', referenceCount: 2,
    linkPermissionId: 'perm-123', linkAccessGrantedAt: new Date(), save: async () => {},
  };
  mockAccounts(p, m, { [OWNER]: 'owner-token' });
  p.set(m.StorageFile, 'findById', async () => file);
  p.set(m.StorageFile, 'countDocuments', async () => 0); // no forwarded sibling rows
  p.set(m.StorageOperationLog, 'create', async () => ({}));
  p.set(m.drive, 'revokeLinkAccess', async () => { order.push('revoke'); return { revoked: true }; });
  p.set(m.drive, 'deleteFile', async () => { order.push('delete'); return { deleted: true }; });
  try {
    const kept = await m.storageService.safeDeleteFile({ fileId: FILE, requesterId: OWNER });
    assert.equal(kept.deleted, false);
    assert.deepEqual(order, []); // still referenced: link untouched
    assert.equal(file.linkPermissionId, 'perm-123');

    file.referenceCount = 1;
    const deleted = await m.storageService.safeDeleteFile({ fileId: FILE, requesterId: OWNER });
    assert.equal(deleted.deleted, true);
    assert.deepEqual(order, ['revoke', 'delete']);
    assert.equal(file.status, 'deleted');
    assert.equal(file.linkPermissionId, null);
    assert.equal(file.linkAccessGrantedAt, null);
  } finally {
    p.restore();
  }
});

test('revokeLinkAccessForFile: delete-for-everyone revokes only when no live reference remains', async () => {
  const m = await load();
  const p = patcher();
  const file = {
    _id: FILE, ownerId: OWNER, provider: 'google_drive', providerFileId: 'drive-1',
    status: 'active', referenceCount: 1,
    linkPermissionId: 'perm-123', linkAccessGrantedAt: new Date(), save: async () => {},
  };
  let otherReferences = 1;
  let revokeCalls = 0;
  mockAccounts(p, m, { [OWNER]: 'owner-token' });
  p.set(m.StorageFile, 'findById', async () => file);
  p.set(m.StorageFile, 'countDocuments', async () => 0); // no forwarded sibling rows
  p.set(m.MessageAttachment, 'countDocuments', async () => otherReferences);
  p.set(m.drive, 'revokeLinkAccess', async () => { revokeCalls += 1; return { revoked: true }; });
  p.set(m.drive, 'deleteFile', async () => { throw new Error('must not delete owner file'); });
  try {
    const kept = await m.storageService.revokeLinkAccessForFile({
      storageFileId: FILE, attachmentId: '507f1f77bcf86cd799439016',
      conversationId: CONV, requesterId: OWNER,
    });
    assert.equal(kept.revoked, false);
    assert.equal(kept.reason, 'still_referenced');
    assert.equal(revokeCalls, 0);
    assert.equal(file.linkPermissionId, 'perm-123');

    otherReferences = 0;
    const revoked = await m.storageService.revokeLinkAccessForFile({
      storageFileId: FILE, attachmentId: '507f1f77bcf86cd799439016',
      conversationId: CONV, requesterId: OWNER,
    });
    assert.equal(revoked.revoked, true);
    assert.equal(revokeCalls, 1);
    assert.equal(file.linkPermissionId, null);
    assert.equal(file.status, 'active'); // file itself not deleted
  } finally {
    p.restore();
  }
});
