import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv();

/**
 * Messenger groups: mutual-follow gate on create/add, system messages,
 * private-chat rejection, leave + automatic admin transfer, group
 * photo. No-DB in-memory matcher (messaging.mutual-follow pattern).
 */
const A = '507f1f77bcf86cd799439011';
const B = '507f1f77bcf86cd799439012';
const C = '507f1f77bcf86cd799439013';
const D = '507f1f77bcf86cd799439014';

const { User } = await import('../src/models/User.js');
const { UserBlock } = await import('../src/models/UserBlock.js');
const { Follow } = await import('../src/models/Follow.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { ConversationParticipant } = await import('../src/models/ConversationParticipant.js');
const { Message } = await import('../src/models/Message.js');
const { messagingService, assertMutualFollowForGroup } = await import(
  '../src/services/messaging.service.js'
);

let store;
let seq;
const nextId = () =>
  `507f1f77bcf86cd79944${String(1000 + ++seq).padStart(4, '0')}`.slice(0, 24);

function resetStore() {
  seq = 0;
  store = {
    users: [A, B, C, D].map((id, i) => ({
      _id: id,
      fullName: `Member ${i + 1}`,
      username: `member${i + 1}`,
      avatarUrl: '',
      status: 'active',
      deletedAt: null,
      privacy: { allowMessages: true },
    })),
    follows: [],
    conversations: [],
    participants: [],
    messages: [],
  };
}

function matches(doc, query) {
  return Object.entries(query || {}).every(([key, cond]) => {
    if (key === '$or') return cond.some((sub) => matches(doc, sub));
    if (key === '$and') return cond.every((sub) => matches(doc, sub));
    const value = doc[key];
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      if ('$in' in cond) return cond.$in.map(String).includes(String(value));
      if ('$nin' in cond) return !cond.$nin.map(String).includes(String(value));
      if ('$ne' in cond) return String(value) !== String(cond.$ne);
      return true;
    }
    if (cond === null) return value == null;
    return String(value) === String(cond);
  });
}

const clone = (row) => (row == null ? row : JSON.parse(JSON.stringify(row)));

class Query {
  constructor(rows, { single = false } = {}) {
    this.rows = rows;
    this.single = single;
    this.sortSpec = null;
  }
  select() { return this; }
  populate() { return this; }
  skip() { return this; }
  limit() { return this; }
  sort(spec) { this.sortSpec = spec; return this; }
  async lean() {
    let rows = this.rows.map(clone);
    if (this.sortSpec) {
      const entries = Object.entries(this.sortSpec);
      rows.sort((x, y) => {
        for (const [key, dir] of entries) {
          if (x[key] < y[key]) return -1 * dir;
          if (x[key] > y[key]) return 1 * dir;
        }
        return 0;
      });
    }
    return this.single ? rows[0] || null : rows;
  }
  then(res, rej) { return this.lean().then(res, rej); }
}

function applyUpdate(row, update) {
  for (const [key, value] of Object.entries(update.$set || {})) row[key] = value;
  for (const [key, value] of Object.entries(update.$inc || {})) {
    row[key] = (row[key] || 0) + value;
  }
}

function patchCollection(model, key) {
  const rows = () => store[key];
  model.find = (filter = {}) => new Query(rows().filter((r) => matches(r, filter)));
  model.findOne = (filter = {}) =>
    new Query(rows().filter((r) => matches(r, filter)).slice(0, 1), { single: true });
  model.findById = (id) =>
    new Query(rows().filter((r) => String(r._id) === String(id)).slice(0, 1), { single: true });
  model.create = async (doc) => {
    const created = {
      _id: nextId(),
      createdAt: new Date(Date.now() + seq * 1000).toISOString(),
      ...doc,
    };
    rows().push(created);
    return { ...clone(created), toObject: () => clone(created) };
  };
  model.exists = async (filter) => {
    const row = rows().find((r) => matches(r, filter));
    return row ? { _id: row._id } : null;
  };
  model.countDocuments = async (filter = {}) =>
    rows().filter((r) => matches(r, filter)).length;
  model.updateOne = async (filter, update) => {
    const row = rows().find((r) => matches(r, filter));
    if (row) applyUpdate(row, update);
    return { modifiedCount: row ? 1 : 0 };
  };
  model.updateMany = async (filter, update) => {
    const hit = rows().filter((r) => matches(r, filter));
    for (const row of hit) applyUpdate(row, update);
    return { modifiedCount: hit.length };
  };
  model.findOneAndUpdate = (filter, update) => {
    const row = rows().find((r) => matches(r, filter));
    if (row) applyUpdate(row, update);
    return new Query(row ? [row] : [], { single: true });
  };
}

patchCollection(User, 'users');
patchCollection(Follow, 'follows');
patchCollection(Conversation, 'conversations');
patchCollection(ConversationParticipant, 'participants');
patchCollection(Message, 'messages');
UserBlock.exists = async () => null;
UserBlock.find = () => new Query([]);
ConversationParticipant.insertMany = async (docs) => {
  const created = docs.map((doc, i) => ({
    _id: nextId(),
    leftAt: null,
    unreadCount: 0,
    createdAt: new Date(Date.now() + seq * 1000 + i).toISOString(),
    ...doc,
  }));
  store.participants.push(...created);
  return created;
};
ConversationParticipant.bulkWrite = async (ops) => {
  for (const op of ops) {
    const { filter, update } = op.updateOne;
    const existing = store.participants.find((p) => matches(p, filter));
    if (existing) applyUpdate(existing, update);
    else {
      store.participants.push({
        _id: nextId(),
        ...filter,
        ...(update.$setOnInsert || {}),
        ...(update.$set || {}),
        leftAt: null,
        unreadCount: 0,
        createdAt: new Date(Date.now() + seq * 1000).toISOString(),
      });
    }
  }
  return {};
};

beforeEach(resetStore);

const follow = (followerId, followingId) => store.follows.push({ followerId, followingId });
const mutual = (x, y) => { follow(x, y); follow(y, x); };
const systemContents = () =>
  store.messages.filter((m) => m.type === 'system').map((m) => m.content);

test('createGroup requires mutual follow with every added member', async () => {
  await assert.rejects(
    () => messagingService.createGroup(A, { name: 'পাঠচক্র', memberIds: [B] }),
    (err) =>
      err.statusCode === 403 &&
      err.code === 'GROUP_MUTUAL_FOLLOW_REQUIRED' &&
      err.details.memberIds.includes(B)
  );
  follow(A, B); // one-way is not enough
  await assert.rejects(
    () => messagingService.createGroup(A, { name: 'পাঠচক্র', memberIds: [B] }),
    (err) => err.code === 'GROUP_MUTUAL_FOLLOW_REQUIRED'
  );
  assert.equal(store.conversations.length, 0);

  follow(B, A);
  mutual(A, C);
  const group = await messagingService.createGroup(A, {
    name: 'পাঠচক্র',
    memberIds: [B, C],
  });
  assert.equal(group.type, 'group');
  assert.equal(store.participants.length, 3);
  const contents = systemContents();
  assert.ok(contents.some((c) => c.includes('created the group')));
  assert.ok(contents.some((c) => c.includes('added') && c.includes('Member 2')));
});

test('addGroupMembers mutual gate, system message, re-add is no-op', async () => {
  mutual(A, B);
  const group = await messagingService.createGroup(A, { name: 'G', memberIds: [B] });
  store.messages = [];

  await assert.rejects(
    () => messagingService.addGroupMembers(group._id, A, [C]),
    (err) => err.code === 'GROUP_MUTUAL_FOLLOW_REQUIRED'
  );
  mutual(A, C);
  const added = await messagingService.addGroupMembers(group._id, A, [C]);
  assert.equal(added.added, 1);
  assert.ok(systemContents().some((c) => c.includes('added') && c.includes('Member 3')));

  // Unfollow afterwards: re-adding an existing member is a no-op,
  // not re-gated.
  store.follows = [];
  const again = await messagingService.addGroupMembers(group._id, A, [C]);
  assert.equal(again.added, 0);

  // Non-admin cannot add.
  await assert.rejects(
    () => messagingService.addGroupMembers(group._id, B, [D]),
    (err) => err.statusCode === 403
  );
  await assertMutualFollowForGroup(A, []); // empty passes
});

test('removeGroupMember rejects private chat; leave + admin transfer to oldest', async () => {
  mutual(A, B);
  mutual(A, C);
  const group = await messagingService.createGroup(A, { name: 'G', memberIds: [B, C] });

  store.conversations.push({
    _id: '507f1f77bcf86cd799439099', type: 'private', createdBy: A,
    directKey: [A, B].sort().join(':'),
  });
  store.participants.push({
    _id: nextId(), conversationId: '507f1f77bcf86cd799439099',
    userId: A, role: 'member', leftAt: null, unreadCount: 0,
    createdAt: new Date().toISOString(),
  });
  await assert.rejects(
    () => messagingService.removeGroupMember('507f1f77bcf86cd799439099', A, A),
    (err) => err.statusCode === 404
  );

  // Non-admin cannot remove others.
  await assert.rejects(
    () => messagingService.removeGroupMember(group._id, B, C),
    (err) => err.statusCode === 403
  );

  store.messages = [];
  // Admin A leaves: B (oldest remaining) becomes admin automatically.
  const result = await messagingService.leaveGroup(group._id, A);
  assert.equal(result.left, true);
  assert.equal(result.newAdminId, B);
  const bRow = store.participants.find(
    (p) => String(p.conversationId) === String(group._id) && String(p.userId) === B
  );
  assert.equal(bRow.role, 'admin');
  const contents = systemContents();
  assert.ok(contents.some((c) => c.includes('left the group')));
  assert.ok(contents.some((c) => c.includes('now a group admin')));

  // New admin removes C: system message recorded.
  store.messages = [];
  const removed = await messagingService.removeGroupMember(group._id, B, C);
  assert.equal(removed.removed, true);
  assert.equal(removed.newAdminId, null);
  assert.ok(systemContents().some((c) => c.includes('removed') && c.includes('Member 3')));
});

test('updateGroupPhoto: admin only, https URL, private chat rejected', async () => {
  mutual(A, B);
  const group = await messagingService.createGroup(A, { name: 'G', memberIds: [B] });

  await assert.rejects(
    () => messagingService.updateGroupPhoto(group._id, B, { avatarUrl: 'https://example.com/g.png' }),
    (err) => err.statusCode === 403
  );
  await assert.rejects(
    () => messagingService.updateGroupPhoto(group._id, A, { avatarUrl: 'http://example.com/g.png' }),
    (err) => err.code === 'INVALID_AVATAR_URL'
  );
  const updated = await messagingService.updateGroupPhoto(group._id, A, {
    avatarUrl: 'https://example.com/g.png',
  });
  assert.equal(updated.avatarUrl, 'https://example.com/g.png');

  store.conversations.push({
    _id: '507f1f77bcf86cd799439098', type: 'private', createdBy: A,
  });
  await assert.rejects(
    () => messagingService.updateGroupPhoto('507f1f77bcf86cd799439098', A, {
      avatarUrl: 'https://example.com/g.png',
    }),
    (err) => err.statusCode === 404
  );
});

test('messenger group cap: 250 total in createGroup and addGroupMembers', async () => {
  const fakeIds = (n, start = 0) =>
    Array.from({ length: n }, (_, i) =>
      `507f1f77bcf86cd79945${String(1000 + start + i).padStart(4, '0')}`.slice(0, 24));
  // 250 invitees + creator = 251 > cap, rejected before other gates.
  await assert.rejects(
    () => messagingService.createGroup(A, { name: 'Big', memberIds: fakeIds(250) }),
    (err) => err.statusCode === 400 && err.code === 'GROUP_MEMBER_LIMIT'
  );
  // 249 invitees + creator = 250 is within the cap (fails later on
  // member availability, proving the cap did not reject it).
  await assert.rejects(
    () => messagingService.createGroup(A, { name: 'Big', memberIds: fakeIds(249) }),
    (err) => err.code !== 'GROUP_MEMBER_LIMIT'
  );

  mutual(A, B);
  mutual(A, C);
  mutual(A, D);
  const group = await messagingService.createGroup(A, { name: 'G', memberIds: [B] });
  // Pad to 249 active participants directly, then one more fits (250).
  for (const userId of fakeIds(247, 500)) {
    store.participants.push({
      _id: nextId(), conversationId: group._id, userId, role: 'member',
      leftAt: null, unreadCount: 0, createdAt: new Date().toISOString(),
    });
  }
  assert.equal(
    store.participants.filter((p) => String(p.conversationId) === String(group._id) && !p.leftAt).length,
    249
  );
  const added = await messagingService.addGroupMembers(group._id, A, [C]);
  assert.equal(added.added, 1);
  // At the cap: any further new member is rejected; re-adding an
  // existing member stays a no-op.
  await assert.rejects(
    () => messagingService.addGroupMembers(group._id, A, [D]),
    (err) => err.statusCode === 400 && err.code === 'GROUP_MEMBER_LIMIT'
  );
  const noop = await messagingService.addGroupMembers(group._id, A, [C]);
  assert.equal(noop.added, 0);
});

test('updateGroup settings: admin-gated, all fields persist', async () => {
  mutual(A, B);
  const group = await messagingService.createGroup(A, { name: 'G', memberIds: [B] });
  await assert.rejects(
    () => messagingService.updateGroup(group._id, B, { name: 'Hacked' }),
    (err) => err.statusCode === 403
  );
  const updated = await messagingService.updateGroup(group._id, A, {
    name: 'Renamed',
    description: 'new description',
    announcement: 'read this',
    onlyAdminsCanSend: true,
    inviteEnabled: false,
  });
  assert.equal(updated.name, 'Renamed');
  assert.equal(updated.description, 'new description');
  assert.equal(updated.announcement, 'read this');
  assert.equal(updated.onlyAdminsCanSend, true);
  assert.equal(updated.inviteEnabled, false);
});
