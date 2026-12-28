import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv, startTestServer, VALID_OBJECT_ID } from './helpers.js';

setTestEnv();

const {
  classifyReadStatuses,
  cleanupDeletedMessageMedia,
  escapeSearchRegex,
  messagingService,
  nextReadWatermark,
  pageWithHasMore,
} = await import('../src/services/messaging.service.js');
const {
  presenceAudienceIds,
  shouldEmitTyping,
  typingConversationsToStop,
} = await import('../src/sockets/index.js');
const { forwardMessageSchema, groupMemberRoleSchema } = await import(
  '../src/validators/messaging.validator.js'
);

const OTHER_ID = '507f1f77bcf86cd799439012';
const THIRD_ID = '507f1f77bcf86cd799439013';

test('pageWithHasMore: limit+1 row decides hasMore exactly', () => {
  assert.deepEqual(pageWithHasMore([1, 2, 3], 3), { items: [1, 2, 3], hasMore: false });
  assert.deepEqual(pageWithHasMore([1, 2, 3, 4], 3), { items: [1, 2, 3], hasMore: true });
  assert.deepEqual(pageWithHasMore([], 3), { items: [], hasMore: false });
});

test('nextReadWatermark never moves backwards', () => {
  const prev = new Date('2026-12-28T10:00:00Z');
  assert.equal(nextReadWatermark(prev, new Date('2026-12-28T09:00:00Z')).getTime(), prev.getTime());
  assert.equal(
    nextReadWatermark(prev, new Date('2026-12-28T11:00:00Z')).toISOString(),
    '2026-12-28T11:00:00.000Z'
  );
  assert.equal(nextReadWatermark(null, prev).getTime(), prev.getTime());
});

test('classifyReadStatuses: private read, group all-read vs partial', () => {
  const msgs = [
    { _id: 'm1', senderId: OTHER_ID }, // private: I read it
    { _id: 'm2', senderId: OTHER_ID }, // group: only I read it
    { _id: 'm3', senderId: OTHER_ID }, // group: everyone read it
  ];
  const readers = new Map([
    ['m1', new Set([VALID_OBJECT_ID])],
    ['m2', new Set([VALID_OBJECT_ID])],
    ['m3', new Set([VALID_OBJECT_ID, THIRD_ID])],
  ]);
  const group = classifyReadStatuses(msgs, [VALID_OBJECT_ID, OTHER_ID, THIRD_ID], readers);
  assert.deepEqual(group.fullyReadIds, ['m3']);
  assert.deepEqual(group.deliveredIds, ['m1', 'm2']);
  const priv = classifyReadStatuses([msgs[0]], [VALID_OBJECT_ID, OTHER_ID], readers);
  assert.deepEqual(priv.fullyReadIds, ['m1']);
  assert.deepEqual(priv.deliveredIds, []);
});

test('presenceAudienceIds: only partners + mutuals, never self or duplicates', () => {
  const audience = presenceAudienceIds({
    selfId: VALID_OBJECT_ID,
    conversationPartnerIds: [OTHER_ID, VALID_OBJECT_ID],
    mutualIds: [OTHER_ID, THIRD_ID],
  });
  assert.deepEqual(audience.sort(), [OTHER_ID, THIRD_ID].sort());
  assert.deepEqual(presenceAudienceIds({ selfId: VALID_OBJECT_ID }), []);
});

test('typing throttle is per-conversation; stop clears and is owed on disconnect', () => {
  const state = new Map();
  assert.equal(shouldEmitTyping(state, 'conv-a', true, 1000), true);
  assert.equal(shouldEmitTyping(state, 'conv-a', true, 1500), false); // throttled
  assert.equal(shouldEmitTyping(state, 'conv-b', true, 1500), true); // other conv unaffected
  assert.deepEqual(typingConversationsToStop(state).sort(), ['conv-a', 'conv-b']);
  assert.equal(shouldEmitTyping(state, 'conv-a', false, 1600), true); // stop always passes
  assert.deepEqual(typingConversationsToStop(state), ['conv-b']);
  assert.equal(shouldEmitTyping(state, 'conv-a', true, 1700), true); // restart not throttled
});

test('groupMemberRoleSchema / forwardMessageSchema shapes', () => {
  assert.equal(groupMemberRoleSchema.safeParse({ role: 'admin' }).success, true);
  assert.equal(groupMemberRoleSchema.safeParse({ role: 'member' }).success, true);
  assert.equal(groupMemberRoleSchema.safeParse({ role: 'owner' }).success, false);
  assert.deepEqual(forwardMessageSchema.parse({ conversationId: OTHER_ID }), {
    conversationId: OTHER_ID,
  });
  assert.deepEqual(forwardMessageSchema.parse({ targetConversationId: OTHER_ID }), {
    conversationId: OTHER_ID,
  });
  assert.equal(forwardMessageSchema.safeParse({}).success, false);
  assert.equal(forwardMessageSchema.safeParse({ conversationId: 'nope' }).success, false);
});

test('setGroupMemberRole rejects an invalid role before any DB access', async () => {
  await assert.rejects(
    () => messagingService.setGroupMemberRole(OTHER_ID, VALID_OBJECT_ID, THIRD_ID, 'owner'),
    (err) => err.statusCode === 400 && err.code === 'INVALID_ROLE'
  );
});

test('escapeSearchRegex neutralises regex metacharacters', () => {
  assert.equal(escapeSearchRegex('a.b*c?'), 'a\\.b\\*c\\?');
  assert.equal(escapeSearchRegex('হ্যালো'), 'হ্যালো');
});

test('cleanupDeletedMessageMedia: marks when no revoke helper, revokes when present', async () => {
  const msg = {
    _id: 'm1', attachmentId: 'att1', conversationId: 'conv1',
  };
  const marked = [];
  const noHelper = await cleanupDeletedMessageMedia(msg, VALID_OBJECT_ID, {
    attachment: { storageFileId: 'file1' },
    storageService: {}, // revokeLinkAccessForFile not implemented yet
    markAttachmentDeleted: async (id) => marked.push(id),
  });
  assert.deepEqual(noHelper, { mediaCleanup: 'marked' });
  assert.deepEqual(marked, ['att1']);

  const revoked = [];
  const withHelper = await cleanupDeletedMessageMedia(msg, VALID_OBJECT_ID, {
    attachment: { storageFileId: 'file1' },
    storageService: {
      revokeLinkAccessForFile: async (args) => { revoked.push(args); return { revoked: true }; },
    },
    markAttachmentDeleted: async (id) => marked.push(id),
  });
  assert.deepEqual(withHelper, { mediaCleanup: 'revoked' });
  assert.equal(revoked[0].storageFileId, 'file1');
  assert.equal(revoked[0].requesterId, VALID_OBJECT_ID);

  assert.deepEqual(
    await cleanupDeletedMessageMedia({ _id: 'm2', attachmentId: null }, VALID_OBJECT_ID, {}),
    { mediaCleanup: 'none' }
  );
});

test('new endpoints are mounted and require auth (401, not 404)', async () => {
  const { baseUrl, close } = await startTestServer();
  try {
    const checks = [
      ['GET', `/api/v1/conversations/${OTHER_ID}/messages/search?q=hi`],
      ['POST', `/api/v1/messages/${OTHER_ID}/forward`],
      ['PATCH', `/api/v1/groups/${OTHER_ID}/members/${THIRD_ID}/role`],
      ['GET', `/api/v1/storage/files/${OTHER_ID}/access`],
      ['POST', '/api/v1/storage/files/direct/complete'],
    ];
    for (const [method, path] of checks) {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: method === 'GET' ? undefined : JSON.stringify({}),
      });
      assert.equal(res.status, 401, `${method} ${path} should require auth`);
    }
  } finally {
    await close();
  }
});
