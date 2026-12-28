import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv();

const RECIPIENT = '507f1f77bcf86cd799439011';
const ACTOR = '507f1f77bcf86cd799439012';
const OTHER = '507f1f77bcf86cd799439013';
const NOTIF_ID = '507f1f77bcf86cd799439014';
const POST_ID = '507f1f77bcf86cd799439015';

function chain(result) {
  const q = {
    populate: () => q, sort: () => q, skip: () => q,
    limit: () => q, select: () => q,
    lean: async () => result,
    then: (res, rej) => Promise.resolve(result).then(res, rej),
  };
  return q;
}

async function withStubs(stubs, run) {
  const saved = stubs.map(([model, method]) => [model, method, model[method]]);
  for (const [model, method, fn] of stubs) model[method] = fn;
  try {
    return await run();
  } finally {
    for (const [model, method, fn] of saved) model[method] = fn;
  }
}

async function load() {
  const svc = await import('../src/services/notification.service.js');
  const { Notification } = await import('../src/models/Notification.js');
  const { NotificationPreference } = await import('../src/models/NotificationPreference.js');
  const { User } = await import('../src/models/User.js');
  const { UserBlock } = await import('../src/models/UserBlock.js');
  svc.resetNotificationRateForTests();
  return { svc, Notification, NotificationPreference, User, UserBlock };
}

const activePair = (User) => [
  User, 'find',
  () => chain([
    { _id: RECIPIENT, status: 'active', deletedAt: null },
    { _id: ACTOR, status: 'active', deletedAt: null },
  ]),
];

function createStubs({ Notification, NotificationPreference, User, UserBlock }, overrides = {}) {
  const created = [];
  const stubs = [
    activePair(User),
    [UserBlock, 'exists', async () => null],
    [NotificationPreference, 'findOne', () => chain(null)],
    [Notification, 'exists', async () => null],
    [Notification, 'findOneAndUpdate', async () => null],
    [Notification, 'create', async (doc) => { created.push(doc); return { ...doc, _id: NOTIF_ID }; }],
    [Notification, 'findById', () => chain({
      _id: NOTIF_ID,
      actorId: { _id: ACTOR, fullName: 'Actor', username: 'actor', avatarUrl: '' },
      latestActorIds: [{ _id: ACTOR, fullName: 'Actor', username: 'actor', avatarUrl: '' }],
    })],
    [Notification, 'countDocuments', async () => 3],
    ...Object.entries(overrides).map(([key, fn]) => {
      const [modelName, method] = key.split('.');
      const models = { Notification, NotificationPreference, User, UserBlock };
      return [models[modelName], method, fn];
    }),
  ];
  return { stubs, created };
}

test('sanitizeInternalLink: internal only', async () => {
  const { svc } = await load();
  assert.equal(svc.sanitizeInternalLink('/posts/123'), '/posts/123');
  assert.equal(svc.sanitizeInternalLink('/messages?conversation=abc'), '/messages?conversation=abc');
  assert.equal(svc.sanitizeInternalLink('https://evil.example/x'), '');
  assert.equal(svc.sanitizeInternalLink('//evil.example/x'), '');
  assert.equal(svc.sanitizeInternalLink('javascript:alert(1)'), '');
  assert.equal(svc.sanitizeInternalLink('/\\evil.example'), '');
  assert.equal(svc.sanitizeInternalLink('/posts/1 2'), '');
  assert.equal(svc.sanitizeInternalLink(''), '');
  assert.equal(svc.sanitizeInternalLink(null), '');
});

test('preference mapping incl. follows/mentions/replies/announcements + legacy fallback', async () => {
  const { svc } = await load();
  assert.equal(svc.preferenceEnabled({ inAppFollows: false }, 'follow'), false);
  assert.equal(svc.preferenceEnabled({ inAppFollows: false }, 'follow_back'), false);
  assert.equal(svc.preferenceEnabled({ inAppMentions: false }, 'mention'), false);
  assert.equal(svc.preferenceEnabled({ inAppReplies: false }, 'reply'), false);
  assert.equal(svc.preferenceEnabled({ inAppAnnouncements: false }, 'announcement'), false);
  // Legacy doc: only inAppComments set -> governs mention/reply.
  assert.equal(svc.preferenceEnabled({ inAppComments: false }, 'mention'), false);
  assert.equal(svc.preferenceEnabled({ inAppComments: false }, 'reply'), false);
  // New toggle wins over legacy.
  assert.equal(svc.preferenceEnabled({ inAppComments: false, inAppMentions: true }, 'mention'), true);
  assert.equal(svc.preferenceEnabled(null, 'follow'), true);
  assert.equal(svc.preferenceEnabled({}, 'reaction'), true);
});

test('group/dedupe keys: grouping, idempotency, window bucket', async () => {
  const { svc } = await load();
  assert.equal(svc.buildGroupKey({ type: 'reaction', link: '/posts/1' }), 'reaction:/posts/1');
  assert.equal(svc.buildGroupKey({ type: 'announcement', link: '/feed' }), '');
  assert.equal(svc.buildGroupKey({ type: 'follow', link: '/members/a', groupKey: 'follow' }), 'follow');
  const base = { recipientId: RECIPIENT, actorId: ACTOR, type: 'comment', link: '/posts/1' };
  assert.equal(svc.buildDedupeKey({ ...base, idempotencyKey: 'comment:9' }), `${RECIPIENT}:comment:9`);
  assert.equal(svc.buildDedupeKey(base), null); // comments are distinct events
  const day = 24 * 60 * 60 * 1000;
  const k1 = svc.buildDedupeKey({ ...base, type: 'reaction', now: day * 10 + 5 });
  const k2 = svc.buildDedupeKey({ ...base, type: 'reaction', now: day * 10 + 5000 });
  const k3 = svc.buildDedupeKey({ ...base, type: 'reaction', now: day * 11 + 5 });
  assert.equal(k1, k2);
  assert.notEqual(k1, k3);
});

test('createNotification: populated actor, group fields, external link stripped', async () => {
  const ctx = await load();
  const { stubs, created } = createStubs(ctx);
  await withStubs(stubs, async () => {
    const result = await ctx.svc.createNotification({
      recipientId: RECIPIENT, actorId: ACTOR, type: 'comment',
      title: 't', body: 'b', link: 'https://evil.example/phish',
      idempotencyKey: 'comment:1',
    });
    assert.equal(result.actorId.fullName, 'Actor');
    assert.equal(created.length, 1);
    assert.equal(created[0].link, '');
    assert.equal(created[0].dedupeKey, `${RECIPIENT}:comment:1`);
    assert.equal(created[0].actorCount, 1);
    assert.equal(created[0].eventCount, 1);
    assert.ok(created[0].expiresAt > new Date());
    assert.ok(created[0].lastEventAt instanceof Date);
  });
});

test('createNotification: block, banned actor, non-active recipient, pref off, self', async () => {
  const ctx = await load();
  const args = {
    recipientId: RECIPIENT, actorId: ACTOR, type: 'follow',
    title: 't', link: '/members/actor', groupKey: 'follow',
  };
  // Blocked either direction.
  let { stubs, created } = createStubs(ctx, { 'UserBlock.exists': async () => ({ _id: OTHER }) });
  await withStubs(stubs, async () => {
    assert.equal(await ctx.svc.createNotification(args), null);
    assert.equal(created.length, 0);
  });
  // Banned actor.
  ({ stubs, created } = createStubs(ctx, {
    'User.find': () => chain([
      { _id: RECIPIENT, status: 'active', deletedAt: null },
      { _id: ACTOR, status: 'banned', deletedAt: null },
    ]),
  }));
  await withStubs(stubs, async () => {
    assert.equal(await ctx.svc.createNotification(args), null);
    assert.equal(created.length, 0);
  });
  // Suspended / pending / deleted recipient.
  for (const recipient of [
    { _id: RECIPIENT, status: 'suspended', deletedAt: null },
    { _id: RECIPIENT, status: 'pending', deletedAt: null },
    { _id: RECIPIENT, status: 'active', deletedAt: new Date() },
  ]) {
    ({ stubs, created } = createStubs(ctx, {
      'User.find': () => chain([recipient, { _id: ACTOR, status: 'active', deletedAt: null }]),
    }));
    await withStubs(stubs, async () => {
      assert.equal(await ctx.svc.createNotification(args), null);
      assert.equal(created.length, 0);
    });
  }
  // Follow preference off (user.service path now goes through here).
  ({ stubs, created } = createStubs(ctx, {
    'NotificationPreference.findOne': () => chain({ inAppFollows: false }),
  }));
  await withStubs(stubs, async () => {
    assert.equal(await ctx.svc.createNotification(args), null);
    assert.equal(created.length, 0);
  });
  // Self-notification.
  assert.equal(await ctx.svc.createNotification({ ...args, recipientId: ACTOR }), null);
});

test('createNotification: dedupe hit and grouping aggregate update', async () => {
  const ctx = await load();
  // Dedupe: existing dedupeKey -> no create.
  let { stubs, created } = createStubs(ctx, {
    'Notification.exists': async () => ({ _id: OTHER }),
  });
  await withStubs(stubs, async () => {
    assert.equal(await ctx.svc.createNotification({
      recipientId: RECIPIENT, actorId: ACTOR, type: 'reaction',
      title: 't', link: `/posts/${POST_ID}`,
    }), null);
    assert.equal(created.length, 0);
  });

  // Grouping: unread group row exists -> atomic aggregate, no new row.
  let groupFilter; let groupPipeline;
  const groupedDoc = {
    _id: NOTIF_ID, actorCount: 4, eventCount: 5,
    async populate() { this.actorId = { _id: ACTOR, fullName: 'Actor' }; },
    toObject() { return { _id: this._id, actorCount: 4, eventCount: 5, actorId: this.actorId }; },
  };
  ({ stubs, created } = createStubs(ctx, {
    'Notification.findOneAndUpdate': async (filter, pipeline) => {
      groupFilter = filter; groupPipeline = pipeline; return groupedDoc;
    },
  }));
  await withStubs(stubs, async () => {
    const result = await ctx.svc.createNotification({
      recipientId: RECIPIENT, actorId: ACTOR, type: 'comment',
      title: 't', link: `/posts/${POST_ID}`, idempotencyKey: 'comment:2',
    });
    assert.equal(result.actorCount, 4);
    assert.equal(result.eventCount, 5);
    assert.equal(result.actorId.fullName, 'Actor');
    assert.equal(created.length, 0);
    assert.equal(groupFilter.groupKey, `comment:/posts/${POST_ID}`);
    assert.equal(groupFilter.isRead, false);
    assert.ok(Array.isArray(groupPipeline));
    assert.ok(JSON.stringify(groupPipeline).includes('latestActorIds'));
  });
});

test('notification creation rate cap per actor+recipient', async () => {
  const { svc } = await load();
  const now = Date.now();
  for (let i = 0; i < svc.NOTIFICATION_RATE.perActorRecipient; i += 1) {
    assert.equal(svc.checkNotificationRate(ACTOR, RECIPIENT, now), true);
  }
  assert.equal(svc.checkNotificationRate(ACTOR, RECIPIENT, now), false);
  assert.equal(svc.checkNotificationRate(ACTOR, OTHER, now), true);
  assert.equal(svc.checkNotificationRate(null, RECIPIENT, now), true); // system
  svc.resetNotificationRateForTests();
});

test('listNotifications: cursor + unread filter + populated actor + nextCursor', async () => {
  const ctx = await load();
  const row = {
    _id: NOTIF_ID, lastEventAt: new Date(), isRead: false,
    actorId: { _id: ACTOR, fullName: 'Actor' },
  };
  let findFilter; let sortSpec;
  const q = {
    populate: () => q, skip: () => q, limit: () => q,
    sort: (s) => { sortSpec = s; return q; },
    lean: async () => [row, { ...row, _id: OTHER }],
  };
  await withStubs([
    [ctx.Notification, 'find', (filter) => { findFilter = filter; return q; }],
    [ctx.Notification, 'countDocuments', async (filter) => (filter.isRead === false ? 7 : 9)],
  ], async () => {
    const page = await ctx.svc.listNotifications(RECIPIENT, { limit: 1, unreadOnly: true });
    assert.equal(page.items.length, 1);
    assert.equal(page.items[0].actorId.fullName, 'Actor');
    assert.equal(page.unreadCount, 7);
    assert.equal(page.total, 9);
    assert.equal(page.hasMore, true);
    assert.ok(page.nextCursor);
    assert.deepEqual(sortSpec, { lastEventAt: -1, _id: -1 });
    assert.ok(JSON.stringify(findFilter).includes('"isRead":false'));

    const next = await ctx.svc.listNotifications(RECIPIENT, { limit: 1, cursor: page.nextCursor });
    assert.ok(next.items.length >= 1);
    await assert.rejects(
      () => ctx.svc.listNotifications(RECIPIENT, { cursor: 'bogus!!' }),
      (e) => e.code === 'INVALID_CURSOR'
    );
    await assert.rejects(
      () => ctx.svc.listNotifications(RECIPIENT, { type: 'bogus' }),
      (e) => e.code === 'INVALID_NOTIFICATION_TYPE'
    );
  });
});

test('read/unread/read-all/delete/clear-read + unread count', async () => {
  const ctx = await load();
  const updated = { _id: NOTIF_ID, isRead: true, actorId: { _id: ACTOR, fullName: 'Actor' } };
  await withStubs([
    [ctx.Notification, 'findOneAndUpdate', () => chain(updated)],
    [ctx.Notification, 'updateMany', async () => ({ modifiedCount: 4 })],
    [ctx.Notification, 'findOneAndDelete', () => chain({ _id: NOTIF_ID })],
    [ctx.Notification, 'deleteMany', async () => ({ deletedCount: 2 })],
    [ctx.Notification, 'countDocuments', async () => 1],
  ], async () => {
    const read = await ctx.svc.markNotificationRead(RECIPIENT, NOTIF_ID);
    assert.equal(read.notification.actorId.fullName, 'Actor');
    assert.equal(read.unreadCount, 1);
    const unread = await ctx.svc.markNotificationUnread(RECIPIENT, NOTIF_ID);
    assert.ok(unread.notification);
    assert.deepEqual(await ctx.svc.markAllNotificationsRead(RECIPIENT), {
      markedAllRead: true, modifiedCount: 4, unreadCount: 0,
    });
    assert.equal((await ctx.svc.deleteNotification(RECIPIENT, NOTIF_ID)).deleted, true);
    assert.equal((await ctx.svc.clearReadNotifications(RECIPIENT)).deletedCount, 2);
    assert.deepEqual(await ctx.svc.getUnreadCount(RECIPIENT), { unreadCount: 1, total: 1 });
    await assert.rejects(
      () => ctx.svc.markNotificationRead(RECIPIENT, 'not-an-id'),
      (e) => e.statusCode === 404
    );
  });
  // Not-owned / missing row -> 404.
  await withStubs([
    [ctx.Notification, 'findOneAndUpdate', () => chain(null)],
  ], async () => {
    await assert.rejects(
      () => ctx.svc.markNotificationUnread(RECIPIENT, NOTIF_ID),
      (e) => e.statusCode === 404
    );
  });
});

test('preferences: defaults merged, only known boolean keys saved', async () => {
  const ctx = await load();
  await withStubs([
    [ctx.NotificationPreference, 'findOne', () => chain({ inAppReactions: false })],
  ], async () => {
    const prefs = await ctx.svc.getNotificationPreferences(RECIPIENT);
    assert.equal(prefs.inAppReactions, false);
    assert.equal(prefs.inAppFollows, true);
    assert.equal(prefs.inAppMentions, true);
    assert.equal(prefs.inAppReplies, true);
  });
  let savedPatch;
  await withStubs([
    [ctx.NotificationPreference, 'findOneAndUpdate', (_f, update) => {
      savedPatch = update.$set;
      return chain({ ...update.$set });
    }],
  ], async () => {
    await ctx.svc.updateNotificationPreferences(RECIPIENT, {
      inAppFollows: false, inAppMentions: 'yes', hacker: true,
    });
    assert.deepEqual(savedPatch, { inAppFollows: false });
  });
});

test('notifyAnnouncement: fan-out honours prefs + blocks, idempotent keys', async () => {
  const ctx = await load();
  const optedOut = OTHER;
  const blockedUser = '507f1f77bcf86cd799439016';
  const normal = '507f1f77bcf86cd799439017';
  let findCalls = 0;
  let insertedDocs = null;
  await withStubs([
    [ctx.User, 'findById', () => chain({ _id: ACTOR, status: 'active', deletedAt: null, fullName: 'Admin' })],
    [ctx.User, 'find', () => {
      findCalls += 1;
      return chain(findCalls === 1
        ? [{ _id: optedOut }, { _id: blockedUser }, { _id: normal }]
        : []);
    }],
    [ctx.NotificationPreference, 'find', () => chain([{ userId: optedOut, inAppAnnouncements: false }])],
    [ctx.UserBlock, 'find', () => chain([{ blockerId: blockedUser, blockedId: ACTOR }])],
    [ctx.Notification, 'insertMany', async (docs) => {
      insertedDocs = docs;
      return docs.map((d) => ({ ...d, _id: NOTIF_ID, toObject() { return { ...d, _id: NOTIF_ID }; } }));
    }],
  ], async () => {
    const result = await ctx.svc.notifyAnnouncement({
      announcement: { _id: POST_ID, titleBn: 'ঘোষণা', bodyBn: 'বিস্তারিত' },
      actorId: ACTOR,
    });
    assert.equal(result.recipients, 3);
    assert.equal(result.created, 1);
    assert.equal(result.skipped, 2);
    assert.equal(insertedDocs.length, 1);
    assert.equal(String(insertedDocs[0].recipientId), normal);
    assert.equal(insertedDocs[0].link, '/feed');
    assert.equal(insertedDocs[0].dedupeKey, `${normal}:announcement:${POST_ID}`);
    assert.equal(insertedDocs[0].groupKey, `announcement:${POST_ID}`);
  });
});

test('cleanupExpiredNotifications: backfill + legacy sweeps', async () => {
  const ctx = await load();
  let findCalls = 0;
  await withStubs([
    [ctx.Notification, 'updateMany', async () => ({ modifiedCount: 5 })],
    [ctx.Notification, 'find', () => {
      findCalls += 1;
      return chain(findCalls <= 2 ? [{ _id: NOTIF_ID }] : []);
    }],
    [ctx.Notification, 'deleteMany', async () => ({ deletedCount: 1 })],
  ], async () => {
    const result = await ctx.svc.cleanupExpiredNotifications({ batchSize: 10 });
    assert.equal(result.backfilled, 5);
    assert.equal(result.deletedRead, 1);
    assert.equal(result.deletedOld, 1);
  });
});

test('indexes: cursor, group, dedupe-unique, TTL', async () => {
  const { Notification } = await import('../src/models/Notification.js');
  const indexes = Notification.schema.indexes();
  const has = (pred) => indexes.some(([keys, opts]) => pred(keys, opts || {}));
  assert.ok(has((k) => k.recipientId === 1 && k.lastEventAt === -1 && k._id === -1));
  assert.ok(has((k) => k.recipientId === 1 && k.isRead === 1 && k.lastEventAt === -1));
  assert.ok(has((k) => k.recipientId === 1 && k.groupKey === 1 && k.isRead === 1));
  assert.ok(has((k, o) => k.dedupeKey === 1 && o.unique === true && o.partialFilterExpression));
  assert.ok(has((k, o) => k.expiresAt === 1 && o.expireAfterSeconds === 0));
});

test('validators + routes + creators wiring', async () => {
  const { notificationListQuerySchema } = await import('../src/validators/notification.validator.js');
  const { notificationPrefsSchema } = await import('../src/validators/messaging.validator.js');
  assert.equal(notificationListQuerySchema.parse({ unreadOnly: 'true' }).unreadOnly, true);
  assert.equal(notificationListQuerySchema.parse({}).limit, 20);
  assert.throws(() => notificationListQuerySchema.parse({ type: 'bogus' }));
  assert.throws(() => notificationListQuerySchema.parse({ limit: 500 }));
  const prefs = notificationPrefsSchema.parse({ inAppFollows: false, inAppMentions: false, inAppReplies: true });
  assert.equal(prefs.inAppFollows, false);

  const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
  const routes = read('../src/routes/notifications.routes.js');
  for (const fragment of [
    "'/unread-count'", "'/read-all'", "'/clear-read'",
    "'/:id/read'", "'/:id/unread'", "router.delete(\n  '/:id'",
    'notificationWriteRateLimiter', 'notificationReadRateLimiter',
  ]) {
    assert.ok(routes.includes(fragment), `routes missing ${fragment}`);
  }
  const svc = read('../src/services/notification.service.js');
  for (const event of [
    'notification:new', 'notification:updated', 'notification:read',
    'notification:unread', 'notification:read-all', 'notification:deleted',
    'notification:cleared',
  ]) {
    assert.ok(svc.includes(`'${event}'`), `service missing ${event}`);
  }
  // All creators go through the central service.
  const userService = read('../src/services/user.service.js');
  assert.ok(!userService.includes('Notification.create'));
  assert.ok(userService.includes("from './notification.service.js'"));
  const adminService = read('../src/services/admin.service.js');
  assert.ok(adminService.includes('notifyAnnouncement'));
  const server = read('../src/server.js');
  assert.ok(server.includes('startNotificationCleanupJob'));
});
