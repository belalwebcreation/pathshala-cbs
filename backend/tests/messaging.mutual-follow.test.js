import assert from 'node:assert/strict';
import test, { after, beforeEach } from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv();

/**
 * Mutual-follow direct-messaging gate (no-DB, monkey-patched models —
 * same pattern as storage.per-user.test.js). A tiny in-memory store
 * stands in for Follow/User/Conversation/Participant/Message/Notification.
 */
const A = '507f1f77bcf86cd799439011';
const B = '507f1f77bcf86cd799439012';
const C = '507f1f77bcf86cd799439013';
const GROUP = '507f1f77bcf86cd799439099';

const { Follow } = await import('../src/models/Follow.js');
const { User } = await import('../src/models/User.js');
const { UserBlock } = await import('../src/models/UserBlock.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { ConversationParticipant } = await import(
  '../src/models/ConversationParticipant.js'
);
const { Message, MESSAGE_TYPES } = await import('../src/models/Message.js');
const { Notification, NOTIFICATION_TYPES } = await import(
  '../src/models/Notification.js'
);
const { NotificationPreference } = await import(
  '../src/models/NotificationPreference.js'
);
const { messagingService, isMutualFollow, FOLLOW_BACK_SYSTEM_MESSAGE } =
  await import('../src/services/messaging.service.js');
const { userService } = await import('../src/services/user.service.js');
const { sendMessageSchema } = await import(
  '../src/validators/messaging.validator.js'
);

let store;
let seq;
function resetStore() {
  seq = 0;
  store = {
    users: [A, B, C].map((id, i) => ({
      _id: id,
      fullName: `Member ${i + 1}`,
      username: `member${i + 1}`,
      avatarUrl: '',
      deletedAt: null,
      status: 'active',
      privacy: { showLocation: true, allowMessages: true },
      stats: { followersCount: 0, followingCount: 0 },
    })),
    follows: [], // { followerId, followingId }
    conversations: [], // { _id, type, directKey?, name?, createdBy }
    participants: [], // { conversationId, userId, role, leftAt, unreadCount }
    messages: [],
    notifications: [],
  };
}

function matches(doc, query) {
  return Object.entries(query).every(([key, cond]) => {
    if (key === '$or') return cond.some((sub) => matches(doc, sub));
    const value = doc[key];
    if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
      if ('$in' in cond) return cond.$in.map(String).includes(String(value));
      if ('$ne' in cond) return String(value) !== String(cond.$ne);
      return false;
    }
    if (cond === null) return value == null;
    return String(value) === String(cond);
  });
}

function chain(value) {
  const self = {
    lean: async () => value,
    select: () => self,
    sort: () => self,
    skip: () => self,
    limit: () => self,
    populate: () => self,
  };
  return self;
}

const nextId = () => `507f1f77bcf86cd79944${String(1000 + ++seq)}`;

const originals = [];
function patch(model, method, impl) {
  originals.push([model, method, model[method]]);
  model[method] = impl;
}

patch(Follow, 'exists', async (q) =>
  store.follows.some((f) => matches(f, q)) ? { _id: nextId() } : null
);
patch(Follow, 'find', (q) => chain(store.follows.filter((f) => matches(f, q))));
patch(Follow, 'create', async (doc) => {
  store.follows.push({ ...doc });
  return doc;
});
patch(Follow, 'findOneAndDelete', async (q) => {
  const idx = store.follows.findIndex((f) => matches(f, q));
  return idx === -1 ? null : store.follows.splice(idx, 1)[0];
});

patch(User, 'findOne', (q) =>
  chain(store.users.find((u) => matches(u, q)) || null)
);
patch(User, 'findById', (id) =>
  chain(store.users.find((u) => String(u._id) === String(id)) || null)
);
patch(User, 'find', (q) => chain(store.users.filter((u) => matches(u, q))));
patch(User, 'exists', async (q) =>
  store.users.some((u) => matches(u, q)) ? { _id: q._id } : null
);
patch(User, 'updateOne', async () => ({}));
patch(User, 'countDocuments', async (q) =>
  store.users.filter((u) => matches(u, q)).length
);

patch(UserBlock, 'exists', async () => null);
patch(UserBlock, 'find', () => chain([]));

patch(Conversation, 'findOne', (q) =>
  chain(store.conversations.find((c) => matches(c, q)) || null)
);
patch(Conversation, 'findById', (id) =>
  chain(store.conversations.find((c) => String(c._id) === String(id)) || null)
);
patch(Conversation, 'find', (q) =>
  chain(store.conversations.filter((c) => matches(c, q)))
);
patch(Conversation, 'create', async (doc) => {
  if (
    doc.directKey &&
    store.conversations.some((c) => c.directKey === doc.directKey)
  ) {
    const err = new Error('duplicate directKey');
    err.code = 11000;
    throw err;
  }
  const created = { _id: nextId(), ...doc };
  store.conversations.push(created);
  return { ...created, toObject: () => ({ ...created }) };
});
patch(Conversation, 'updateOne', async () => ({}));

patch(ConversationParticipant, 'find', (q) =>
  chain(store.participants.filter((p) => matches(p, q)))
);
patch(ConversationParticipant, 'findOne', (q) =>
  chain(store.participants.find((p) => matches(p, q)) || null)
);
patch(ConversationParticipant, 'bulkWrite', async (ops) => {
  for (const op of ops) {
    const { filter, update } = op.updateOne;
    const existing = store.participants.find((p) => matches(p, filter));
    if (existing) Object.assign(existing, update.$set);
    else {
      store.participants.push({
        ...filter,
        ...(update.$setOnInsert || {}),
        ...(update.$set || {}),
        leftAt: null,
        unreadCount: 0,
      });
    }
  }
  return {};
});
patch(ConversationParticipant, 'updateMany', async () => ({}));

// Minimal interpreter for the listConversations aggregation pipeline
// ($match membership -> $lookup conv -> $unwind -> $match visible ->
// $sort -> $facet skip/limit/count) over the in-memory store.
patch(ConversationParticipant, 'aggregate', async (pipeline) => {
  const matchStage = pipeline[0].$match;
  let rows = store.participants
    .filter((p) => String(p.userId) === String(matchStage.userId) && p.leftAt == null)
    .map((p) => ({ ...p, conv: store.conversations.find((c) => String(c._id) === String(p.conversationId)) }))
    .filter((r) => r.conv);
  const visible = pipeline.find((st, i) => i > 0 && st.$match)?.$match.$or || [];
  const directKeys = visible.find((c) => c['conv.directKey']?.$in)?.['conv.directKey'].$in || [];
  rows = rows.filter(
    (r) => r.conv.type !== 'private' || !r.conv.directKey || directKeys.includes(r.conv.directKey)
  );
  rows.sort((a, b) => (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0));
  const facet = pipeline.find((st) => st.$facet).$facet;
  const skip = facet.items.find((st) => st.$skip)?.$skip || 0;
  const limit = facet.items.find((st) => st.$limit)?.$limit ?? rows.length;
  return [{ items: rows.slice(skip, skip + limit), total: rows.length ? [{ count: rows.length }] : [] }];
});

patch(Message, 'create', async (doc) => {
  const created = { _id: nextId(), createdAt: new Date(), ...doc };
  store.messages.push(created);
  return created;
});
patch(Message, 'findById', (id) =>
  chain(store.messages.find((m) => String(m._id) === String(id)) || null)
);
patch(Notification, 'create', async (doc) => {
  const created = { _id: nextId(), createdAt: new Date(), ...doc };
  store.notifications.push(created);
  return created;
});
patch(Notification, 'exists', async (q) =>
  store.notifications.some((n) => matches(n, q)) ? { _id: nextId() } : null
);
patch(Notification, 'findOneAndUpdate', async () => null);
patch(Notification, 'findById', (id) =>
  chain(store.notifications.find((n) => String(n._id) === String(id)) || null)
);
patch(Notification, 'countDocuments', async (q) =>
  store.notifications.filter((n) => matches(n, q)).length
);
patch(NotificationPreference, 'findOne', () => chain(null));
patch(Notification, 'find', () => chain([]));
patch(Notification, 'deleteMany', async () => ({ deletedCount: 0 }));

after(() => {
  for (const [model, method, original] of originals) model[method] = original;
});
beforeEach(resetStore);

const follow = (followerId, followingId) =>
  store.follows.push({ followerId, followingId });
const mutual = (x, y) => {
  follow(x, y);
  follow(y, x);
};
const isFollowBackRequired = (err) =>
  err.statusCode === 403 && err.code === 'FOLLOW_BACK_REQUIRED';

test('enums include follow_back notification and system message; users cannot send system', () => {
  assert.ok(NOTIFICATION_TYPES.includes('follow_back'));
  assert.ok(MESSAGE_TYPES.includes('system'));
  assert.equal(
    sendMessageSchema.safeParse({ type: 'system', content: 'fake' }).success,
    false
  );
});

test('isMutualFollow requires both directions', async () => {
  assert.equal(await isMutualFollow(A, B), false);
  follow(A, B);
  assert.equal(await isMutualFollow(A, B), false);
  follow(B, A);
  assert.equal(await isMutualFollow(A, B), true);
  assert.equal(await isMutualFollow(A, A), false);
});

test('getOrCreateDirect is blocked without mutual follow, allowed with it', async () => {
  await assert.rejects(
    () => messagingService.getOrCreateDirect(A, B),
    isFollowBackRequired
  );
  follow(A, B); // one-way is not enough
  await assert.rejects(
    () => messagingService.getOrCreateDirect(A, B),
    isFollowBackRequired
  );
  follow(B, A);
  const conv = await messagingService.getOrCreateDirect(A, B);
  assert.equal(conv.type, 'private');
  assert.equal(store.participants.length, 2);
  const again = await messagingService.getOrCreateDirect(B, A);
  assert.equal(String(again._id), String(conv._id));
  assert.equal(store.conversations.length, 1);
});

test('sendMessage: private blocked when not mutual, allowed mutual, groups unaffected', async () => {
  mutual(A, B);
  const conv = await messagingService.getOrCreateDirect(A, B);
  const sent = await messagingService.sendMessage(conv._id, A, {
    type: 'text',
    content: 'হ্যালো',
  });
  assert.equal(sent.content, 'হ্যালো');

  // B unfollows: history kept, but sending is now blocked both ways.
  store.follows = store.follows.filter(
    (f) => !(f.followerId === B && f.followingId === A)
  );
  await assert.rejects(
    () =>
      messagingService.sendMessage(conv._id, A, { type: 'text', content: 'x' }),
    isFollowBackRequired
  );
  await assert.rejects(
    () =>
      messagingService.sendMessage(conv._id, B, { type: 'text', content: 'x' }),
    isFollowBackRequired
  );

  // Forged system messages are rejected even in a mutual chat.
  follow(B, A);
  await assert.rejects(
    () =>
      messagingService.sendMessage(conv._id, A, {
        type: 'system',
        content: 'fake welcome',
      }),
    (err) => err.statusCode === 400
  );

  // Group chat needs no follow at all.
  store.conversations.push({
    _id: GROUP,
    type: 'group',
    name: 'পাঠচক্র',
    createdBy: A,
    onlyAdminsCanSend: false,
  });
  store.participants.push({
    conversationId: GROUP,
    userId: A,
    role: 'member',
    leftAt: null,
    unreadCount: 0,
  });
  const groupMsg = await messagingService.sendMessage(GROUP, A, {
    type: 'text',
    content: 'group hello',
  });
  assert.equal(groupMsg.content, 'group hello');
});

test('listConversations hides non-mutual private chats, keeps mutual + groups', async () => {
  follow(A, B); // one-way only
  mutual(A, C);
  const mk = (id, type, directKey) => {
    store.conversations.push({ _id: id, type, directKey, createdBy: A });
    store.participants.push({
      conversationId: id,
      userId: A,
      role: 'member',
      leftAt: null,
      unreadCount: 0,
      isPinned: false,
      updatedAt: new Date(),
    });
  };
  mk('507f1f77bcf86cd799439201', 'private', [A, B].sort().join(':'));
  mk('507f1f77bcf86cd799439202', 'private', [A, C].sort().join(':'));
  mk(GROUP, 'group', undefined);

  const { items } = await messagingService.listConversations(A, {
    page: 1,
    limit: 20,
  });
  const ids = items.map((c) => String(c._id));
  assert.ok(!ids.includes('507f1f77bcf86cd799439201'), 'non-mutual hidden');
  assert.ok(ids.includes('507f1f77bcf86cd799439202'), 'mutual shown');
  assert.ok(ids.includes(GROUP), 'group shown');
  // Data is kept, only hidden.
  assert.equal(store.conversations.length, 3);
});

test('toggleFollow one-way: mutual false, follow notification, no conversation', async () => {
  const result = await userService.toggleFollow(A, B);
  assert.equal(result.following, true);
  assert.equal(result.mutual, false);
  assert.deepEqual(result.followState, {
    isFollowing: true, followsMe: false, isMutual: false,
  });
  assert.equal(store.conversations.length, 0);
  assert.equal(store.notifications.length, 1);
  const [note] = store.notifications;
  assert.equal(note.type, 'follow');
  assert.equal(String(note.recipientId), B);
  assert.equal(String(note.actorId), A);
  assert.equal(note.link, '/members/member1');
});

test('follow-back creates conversation, system message and notifications for both', async () => {
  follow(B, A); // B already follows A
  const result = await userService.toggleFollow(A, B);
  assert.equal(result.following, true);
  assert.equal(result.mutual, true);
  assert.ok(result.conversationId);

  assert.equal(store.conversations.length, 1);
  assert.equal(String(store.conversations[0]._id), result.conversationId);
  assert.equal(store.participants.length, 2);

  assert.equal(store.messages.length, 1);
  assert.equal(store.messages[0].type, 'system');
  assert.equal(store.messages[0].content, FOLLOW_BACK_SYSTEM_MESSAGE);
  assert.equal(
    store.messages[0].content,
    '🎉 নতুন ফলোয়ার যুক্ত হয়েছেন! এখন আপনারা Messenger-এ চ্যাট করতে পারবেন।'
  );

  const notes = store.notifications.filter((n) => n.type === 'follow_back');
  assert.equal(notes.length, 2);
  const forA = notes.find((n) => String(n.recipientId) === A);
  const forB = notes.find((n) => String(n.recipientId) === B);
  assert.equal(String(forA.actorId), B, 'actor is the other user');
  assert.equal(String(forB.actorId), A, 'actor is the other user');
  for (const note of notes) {
    assert.equal(note.link, `/messages?conversation=${result.conversationId}`);
    assert.match(note.title, /নতুন বন্ধু/);
    assert.match(note.body, /Messenger/);
  }
});

test('unfollow returns mutual false and keeps the conversation data', async () => {
  mutual(A, B);
  const conv = await messagingService.getOrCreateDirect(A, B);
  const result = await userService.toggleFollow(A, B);
  assert.equal(result.following, false);
  assert.equal(result.mutual, false);
  assert.deepEqual(result.followState, {
    isFollowing: false, followsMe: true, isMutual: false,
  });
  assert.equal(store.conversations.length, 1);
  assert.equal(String(store.conversations[0]._id), String(conv._id));
  const { items } = await messagingService.listConversations(B, {
    page: 1,
    limit: 20,
  });
  assert.equal(items.length, 0, 'hidden from inbox after unfollow');
});

test('profile and directory expose viewer follow flags', async () => {
  follow(B, A); // B follows viewer A, A does not follow back yet
  const profile = await userService.getPublicProfile(B, A);
  assert.equal(profile.isFollowing, false);
  assert.equal(profile.followsMe, true);
  assert.equal(profile.isMutual, false);

  follow(A, B);
  const { items } = await userService.listMembers({ viewerId: A });
  const memberB = items.find((u) => String(u._id) === B);
  assert.deepEqual(
    {
      isFollowing: memberB.isFollowing,
      followsMe: memberB.followsMe,
      isMutual: memberB.isMutual,
    },
    { isFollowing: true, followsMe: true, isMutual: true }
  );
  const memberC = items.find((u) => String(u._id) === C);
  assert.equal(memberC.isMutual, false);

  const anon = await userService.getPublicProfile(B, null);
  assert.equal(anon.isFollowing, false);
  assert.equal(anon.followsMe, false);
});

test('listMutualMembers returns only mutual follows (new-chat picker)', async () => {
  follow(A, B); // one-way: excluded
  mutual(A, C);
  const { items } = await messagingService.listMutualMembers(A);
  assert.deepEqual(items.map((i) => i.id), [String(C)]);
  assert.equal(items[0].username, 'member3');
});
