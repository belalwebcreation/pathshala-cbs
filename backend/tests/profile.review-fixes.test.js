import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import { setTestEnv, startTestServer } from './helpers.js';

setTestEnv();

/**
 * Profile review fixes (no-DB, monkey-patched models — same pattern as
 * messaging.mutual-follow.test.js): public-profile banned/suspended/
 * block handling, safe privacy flags, follow/block guards + counters,
 * Cloudinary avatar/cover media, reading-lists/reviews/followers/
 * following sub-resources, check-username + rename cooldown/history,
 * reactionsReceived accounting, and auth/me shape.
 */
const A = '507f1f77bcf86cd799439011'; // viewer
const B = '507f1f77bcf86cd799439012'; // target member
const C = '507f1f77bcf86cd799439013'; // banned
const D = '507f1f77bcf86cd799439014'; // suspended
const E = '507f1f77bcf86cd799439015'; // pending
const F = '507f1f77bcf86cd799439016';
const G = '507f1f77bcf86cd799439017';
const MOD = '507f1f77bcf86cd799439018';
const POST = '507f1f77bcf86cd799439020';
const COMMENT = '507f1f77bcf86cd799439030';

const { User } = await import('../src/models/User.js');
const { Follow } = await import('../src/models/Follow.js');
const { UserBlock } = await import('../src/models/UserBlock.js');
const { Notification } = await import('../src/models/Notification.js');
const { NotificationPreference } = await import('../src/models/NotificationPreference.js');
const { ReadingList } = await import('../src/models/ReadingList.js');
const { ReadingListItem } = await import('../src/models/ReadingListItem.js');
const { BookReview } = await import('../src/models/BookReview.js');
const { ConversationParticipant } = await import('../src/models/ConversationParticipant.js');
const { Comment } = await import('../src/models/Comment.js');
const { CommentReaction } = await import('../src/models/CommentReaction.js');
const { Post } = await import('../src/models/Post.js');
const { PostMedia } = await import('../src/models/PostMedia.js');
const { Reaction } = await import('../src/models/Reaction.js');
const { AuditLog } = await import('../src/models/AuditLog.js');
const { ModerationAction } = await import('../src/models/ModerationAction.js');
const { cloudinaryProvider } = await import(
  '../src/integrations/storage/CloudinaryStorageProvider.js'
);
const { userService } = await import('../src/services/user.service.js');
const { commentService } = await import('../src/services/comment.service.js');
const { postService } = await import('../src/services/post.service.js');
const { adminService } = await import('../src/services/admin.service.js');
const { toSafeAuthUser } = await import('../src/services/auth.service.js');
const { signAccessToken } = await import('../src/services/token.service.js');
const { updateProfileSchema, profileListQuerySchema } = await import(
  '../src/validators/social.validator.js'
);

let store;
let seq;
const nextId = () => `507f1f77bcf86cd79944${String(1000 + ++seq)}`;
const t0 = new Date('2026-12-01T00:00:00.000Z').getTime();
const at = (minutes) => new Date(t0 + minutes * 60_000);

function makeUser(_id, username, overrides = {}) {
  return {
    _id,
    fullName: `Member ${username}`,
    username,
    email: `${username}@example.com`,
    avatarUrl: '',
    coverUrl: '',
    avatarPublicId: '',
    coverPublicId: '',
    bio: 'বই ভালোবাসি',
    location: 'Rajshahi',
    interests: [],
    favoriteGenres: [],
    role: 'member',
    status: 'active',
    onboardingCompleted: true,
    privacy: {
      showLocation: true,
      showReadingLists: true,
      allowMessages: true,
      showOnlineStatus: false,
      showLastSeen: false,
      readReceipts: false,
    },
    stats: {
      postsCount: 0,
      commentsCount: 0,
      followersCount: 0,
      followingCount: 0,
      reactionsReceived: 0,
    },
    usernameChangedAt: null,
    lastSeenAt: at(5),
    usernameHistory: [],
    createdAt: at(0),
    deletedAt: null,
    ...overrides,
  };
}

function resetStore() {
  seq = 0;
  store = {
    users: [
      makeUser(A, 'viewer'),
      makeUser(B, 'belal', {
        privacy: {
          showLocation: false,
          showReadingLists: true,
          allowMessages: true,
          showOnlineStatus: false,
          showLastSeen: true,
          readReceipts: false,
        },
      }),
      makeUser(C, 'banneduser', { status: 'banned' }),
      makeUser(D, 'suspendeduser', { status: 'suspended' }),
      makeUser(E, 'pendinguser', { status: 'pending' }),
      makeUser(F, 'farhana'),
      makeUser(G, 'galib'),
      makeUser(MOD, 'moderator1', { role: 'admin' }),
    ],
    follows: [],
    blocks: [],
    notifications: [],
    readingLists: [],
    readingItems: [],
    reviews: [],
    commentReactions: [],
    reactions: [],
    cloudinaryUploads: [],
    cloudinaryDeletes: [],
    participants: [],
  };
}

function getPathValues(doc, path) {
  let values = [doc];
  for (const part of path.split('.')) {
    values = values.flatMap((v) => {
      if (Array.isArray(v)) return v.map((item) => item?.[part]);
      return [v?.[part]];
    });
  }
  return values;
}

function valueEquals(value, cond) {
  if (cond === null) return value == null;
  if (cond instanceof RegExp) return typeof value === 'string' && cond.test(value);
  if (cond instanceof Date) return value instanceof Date && value.getTime() === cond.getTime();
  if (Array.isArray(value)) return value.some((v) => valueEquals(v, cond));
  return String(value) === String(cond);
}

function matches(doc, query) {
  return Object.entries(query || {}).every(([key, cond]) => {
    if (key === '$or') return cond.some((sub) => matches(doc, sub));
    if (key === '$and') return cond.every((sub) => matches(doc, sub));
    const values = getPathValues(doc, key);
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && !(cond instanceof RegExp) && !Array.isArray(cond)) {
      return Object.entries(cond).every(([op, operand]) => {
        if (op === '$in') return values.some((v) => operand.some((o) => valueEquals(v, o)));
        if (op === '$nin') return !values.some((v) => operand.some((o) => valueEquals(v, o)));
        if (op === '$ne') return !values.some((v) => valueEquals(v, operand));
        if (op === '$gt') return values.some((v) => v > operand);
        if (op === '$gte') return values.some((v) => v >= operand);
        if (op === '$lt') return values.some((v) => v < operand);
        if (op === '$lte') return values.some((v) => v <= operand);
        return false;
      });
    }
    return values.some((v) => valueEquals(v, cond));
  });
}

const clone = (value) => (value == null ? value : structuredClone(value));

function project(doc, select) {
  if (!doc || typeof doc !== 'object' || !select) return doc;
  const fields = String(select).split(/\s+/).filter(Boolean);
  const inclusions = fields.filter((f) => !f.startsWith('-'));
  if (!inclusions.length) {
    const out = { ...doc };
    for (const f of fields) delete out[f.slice(1)];
    return out;
  }
  const out = {};
  if (doc._id !== undefined) out._id = doc._id;
  for (const raw of inclusions) {
    const field = raw.replace(/^\+/, '');
    const [head, ...rest] = field.split('.');
    if (doc[head] === undefined) continue;
    if (!rest.length) {
      out[head] = doc[head];
    } else {
      out[head] = out[head] || {};
      let target = out[head];
      let source = doc[head];
      for (const part of rest.slice(0, -1)) {
        target[part] = target[part] || {};
        target = target[part];
        source = source?.[part];
      }
      const last = rest[rest.length - 1];
      if (source?.[last] !== undefined) target[last] = source[last];
    }
  }
  return out;
}

function query(getValue) {
  const ops = { sort: null, skip: 0, limit: null, populate: [], select: null };
  const self = {
    select: (spec) => { ops.select = spec; return self; },
    sort: (spec) => { ops.sort = spec; return self; },
    skip: (n) => { ops.skip = n; return self; },
    limit: (n) => { ops.limit = n; return self; },
    populate: (path) => { ops.populate.push(path); return self; },
    lean: async () => {
      let value = clone(getValue());
      if (Array.isArray(value)) {
        if (ops.sort) {
          const keys = Object.entries(ops.sort);
          value.sort((x, y) => {
            for (const [key, dir] of keys) {
              const xv = x[key] instanceof Date ? x[key].getTime() : x[key];
              const yv = y[key] instanceof Date ? y[key].getTime() : y[key];
              if (xv < yv) return -dir;
              if (xv > yv) return dir;
            }
            return 0;
          });
        }
        if (ops.skip) value = value.slice(ops.skip);
        if (ops.limit != null) value = value.slice(0, ops.limit);
      }
      if (ops.select) {
        value = Array.isArray(value)
          ? value.map((row) => project(row, ops.select))
          : project(value, ops.select);
      }
      for (const path of ops.populate) {
        const rows = Array.isArray(value) ? value : value ? [value] : [];
        for (const row of rows) {
          const ref = row?.[path];
          if (typeof ref === 'string') {
            const user = store.users.find((u) => String(u._id) === ref);
            if (user) {
              row[path] = {
                _id: user._id,
                fullName: user.fullName,
                username: user.username,
                avatarUrl: user.avatarUrl,
              };
            }
          }
        }
      }
      return value;
    },
    then: (resolve, reject) => self.lean().then(resolve, reject),
  };
  return self;
}

function setPath(doc, path, value) {
  const parts = path.split('.');
  let target = doc;
  for (const part of parts.slice(0, -1)) {
    target[part] = target[part] || {};
    target = target[part];
  }
  target[parts[parts.length - 1]] = value;
}

function applyUpdate(doc, update) {
  for (const [path, value] of Object.entries(update.$set || {})) setPath(doc, path, value);
  for (const [path, delta] of Object.entries(update.$inc || {})) {
    const current = getPathValues(doc, path)[0] || 0;
    setPath(doc, path, current + delta);
  }
  for (const [path, push] of Object.entries(update.$push || {})) {
    const arr = getPathValues(doc, path)[0] || [];
    const each = push.$each || [push];
    arr.push(...each);
    setPath(doc, path, push.$slice ? arr.slice(push.$slice) : arr);
  }
}

const originals = [];
function patch(model, method, impl) {
  originals.push([model, method, model[method]]);
  model[method] = impl;
}

patch(User, 'findOne', (q) => query(() => store.users.find((u) => matches(u, q)) || null));
patch(User, 'findById', (id) =>
  query(() => store.users.find((u) => String(u._id) === String(id)) || null));
patch(User, 'find', (q) => query(() => store.users.filter((u) => matches(u, q))));
patch(User, 'exists', async (q) =>
  store.users.some((u) => matches(u, q)) ? { _id: q._id } : null);
patch(User, 'countDocuments', async (q) => store.users.filter((u) => matches(u, q)).length);
patch(User, 'updateOne', async (filter, update) => {
  const doc = store.users.find((u) => matches(u, filter));
  if (!doc) return { modifiedCount: 0 };
  applyUpdate(doc, update);
  return { modifiedCount: 1 };
});
patch(User, 'findOneAndUpdate', (filter, update) =>
  query(() => {
    const doc = store.users.find((u) => matches(u, filter));
    if (!doc) return null;
    applyUpdate(doc, update);
    return doc;
  }));

patch(Follow, 'find', (q) => query(() => store.follows.filter((f) => matches(f, q))));
patch(Follow, 'exists', async (q) =>
  store.follows.some((f) => matches(f, q)) ? { _id: nextId() } : null);
patch(Follow, 'create', async (doc) => {
  if (store.follows.some((f) => matches(f, doc))) {
    const err = new Error('dup'); err.code = 11000; throw err;
  }
  const row = { _id: nextId(), createdAt: at(100 + seq), ...doc };
  store.follows.push(row);
  return row;
});
patch(Follow, 'findOneAndDelete', async (q) => {
  const idx = store.follows.findIndex((f) => matches(f, q));
  return idx === -1 ? null : store.follows.splice(idx, 1)[0];
});
patch(Follow, 'deleteMany', async (q) => {
  const before = store.follows.length;
  store.follows = store.follows.filter((f) => !matches(f, q));
  return { deletedCount: before - store.follows.length };
});
patch(Follow, 'countDocuments', async (q) => store.follows.filter((f) => matches(f, q)).length);

patch(UserBlock, 'exists', async (q) =>
  store.blocks.some((b) => matches(b, q)) ? { _id: nextId() } : null);
patch(UserBlock, 'find', (q) => query(() => store.blocks.filter((b) => matches(b, q))));
patch(UserBlock, 'create', async (doc) => {
  if (store.blocks.some((b) => matches(b, doc))) {
    const err = new Error('dup'); err.code = 11000; throw err;
  }
  const row = { _id: nextId(), createdAt: at(200 + seq), ...doc };
  store.blocks.push(row);
  return row;
});
patch(UserBlock, 'findOneAndDelete', async (q) => {
  const idx = store.blocks.findIndex((b) => matches(b, q));
  return idx === -1 ? null : store.blocks.splice(idx, 1)[0];
});

patch(ConversationParticipant, 'find', (q) =>
  query(() => store.participants.filter((row) => matches(row, q))));
patch(ConversationParticipant, 'exists', async (q) =>
  store.participants.some((row) => matches(row, q)) ? { _id: nextId() } : null);

patch(Notification, 'find', (q) => query(() => store.notifications.filter((n) => matches(n, q))));
patch(Notification, 'findById', (id) =>
  query(() => store.notifications.find((n) => String(n._id) === String(id)) || null));
patch(Notification, 'create', async (doc) => {
  const row = { _id: nextId(), createdAt: at(300 + seq), isRead: false, ...doc };
  store.notifications.push(row);
  return row;
});
patch(Notification, 'exists', async (q) =>
  store.notifications.some((n) => matches(n, q)) ? { _id: nextId() } : null);
patch(Notification, 'findOneAndUpdate', async () => null);
patch(Notification, 'countDocuments', async (q) =>
  store.notifications.filter((n) => matches(n, q)).length);
patch(Notification, 'deleteMany', async (q) => {
  const before = store.notifications.length;
  store.notifications = store.notifications.filter((n) => !matches(n, q));
  return { deletedCount: before - store.notifications.length };
});
patch(NotificationPreference, 'findOne', () => query(() => null));

patch(ReadingList, 'find', (q) => query(() => store.readingLists.filter((l) => matches(l, q))));
patch(ReadingListItem, 'find', (q) =>
  query(() => store.readingItems.filter((i) => matches(i, q))));
patch(ReadingListItem, 'countDocuments', async (q) =>
  store.readingItems.filter((i) => matches(i, q)).length);

patch(BookReview, 'find', (q) => query(() => store.reviews.filter((r) => matches(r, q))));
patch(BookReview, 'countDocuments', async (q) =>
  store.reviews.filter((r) => matches(r, q)).length);

patch(CommentReaction, 'find', (q) =>
  query(() => store.commentReactions.filter((r) => matches(r, q))));
patch(CommentReaction, 'countDocuments', async (q) =>
  store.commentReactions.filter((r) => matches(r, q)).length);
patch(CommentReaction, 'create', async (doc) => {
  if (store.commentReactions.some((r) => matches(r, doc))) {
    const err = new Error('dup'); err.code = 11000; throw err;
  }
  const row = { _id: nextId(), createdAt: at(400 + seq), ...doc };
  store.commentReactions.push(row);
  return row;
});
patch(CommentReaction, 'findOneAndDelete', async (q) => {
  const idx = store.commentReactions.findIndex((r) => matches(r, q));
  return idx === -1 ? null : store.commentReactions.splice(idx, 1)[0];
});

patch(Reaction, 'countDocuments', async (q) =>
  store.reactions.filter((r) => matches(r, q)).length);
patch(PostMedia, 'find', () => query(() => []));
patch(PostMedia, 'deleteMany', async () => ({ deletedCount: 0 }));
patch(AuditLog, 'create', async (doc) => doc);
patch(ModerationAction, 'create', async (doc) => doc);

patch(cloudinaryProvider, 'isConfigured', () => true);
patch(cloudinaryProvider, 'uploadFile', async ({ buffer, folder, transformation }) => {
  const publicId = `${folder}/img${++seq}`;
  store.cloudinaryUploads.push({ bytes: buffer.length, folder, transformation, publicId });
  return {
    provider: 'cloudinary',
    providerFileId: publicId,
    publicId,
    url: `https://res.cloudinary.com/demo/image/upload/v1/${publicId}.jpg`,
    mimeType: 'image/jpeg',
    sizeBytes: buffer.length,
    width: 512,
    height: 512,
  };
});
patch(cloudinaryProvider, 'deleteFile', async ({ publicId }) => {
  store.cloudinaryDeletes.push(publicId);
  return { deleted: true };
});

after(() => {
  for (const [model, method, original] of originals) model[method] = original;
});
beforeEach(resetStore);

const userById = (id) => store.users.find((u) => u._id === id);
const follow = (followerId, followingId, minutes = 10) =>
  store.follows.push({ _id: nextId(), followerId, followingId, createdAt: at(minutes) });
const block = (blockerId, blockedId) =>
  store.blocks.push({ _id: nextId(), blockerId, blockedId, createdAt: at(20) });
const is404 = (err) => err.statusCode === 404 && err.code === 'MEMBER_NOT_FOUND';

test('getPublicProfile: banned/suspended/pending are 404 except self/moderator', async () => {
  for (const id of [C, D, E]) {
    await assert.rejects(() => userService.getPublicProfile(id, null), is404);
    await assert.rejects(() => userService.getPublicProfile(id, { id: A, role: 'member' }), is404);
    const asMod = await userService.getPublicProfile(id, { id: MOD, role: 'admin' });
    assert.equal(String(asMod._id), id);
    const asSelf = await userService.getPublicProfile(id, { id, role: 'member' });
    assert.equal(asSelf.isOwn, true);
  }
  await assert.rejects(() => userService.getPublicProfile('nosuchuser', null), is404);
});

test('getPublicProfile: safe privacy flags, location honours showLocation', async () => {
  const profile = await userService.getPublicProfile('belal', { id: A, role: 'member' });
  assert.equal(profile.location, undefined, 'showLocation=false hides location');
  assert.deepEqual(Object.keys(profile.privacy).sort(), [
    'allowMessages', 'showLocation', 'showReadingLists',
  ]);
  assert.equal(profile.privacy.showLocation, false);
  assert.equal(profile.isBlocked, false);
  assert.deepEqual(profile.followState, {
    isFollowing: false, followsMe: false, isMutual: false,
  });
  assert.equal(profile.avatarPublicId, undefined);

  const own = await userService.getPublicProfile(B, { id: B, role: 'member' });
  assert.equal(own.location, 'Rajshahi', 'owner still sees own location');
  assert.equal(own.privacy.showOnlineStatus, false, 'owner gets full privacy');
  assert.equal(own.privacy.readReceipts, false);
});

test('getPublicProfile: block handling + followState', async () => {
  follow(B, A, 11);
  follow(A, B, 12);
  const mutual = await userService.getPublicProfile(B, A);
  assert.deepEqual(mutual.followState, {
    isFollowing: true, followsMe: true, isMutual: true,
  });

  block(B, A); // target blocked the viewer
  await assert.rejects(() => userService.getPublicProfile(B, A), is404);

  store.blocks = [];
  block(A, B); // viewer blocked the target: profile renders for unblock
  const blocked = await userService.getPublicProfile(B, A);
  assert.equal(blocked.isBlocked, true);
});

test('getPublicProfile: presence gated by privacy + audience, raw lastSeenAt hidden', async () => {
  const belal = userById(B);
  // B hides online status by default: even a mutual partner sees nothing.
  follow(B, A, 11);
  follow(A, B, 12);
  let profile = await userService.getPublicProfile(B, A);
  assert.equal(profile.online, undefined);
  assert.equal(profile.lastSeen, undefined);
  assert.equal(profile.lastSeenAt, undefined);

  // Visible status, but a stranger (no mutual follow, no shared
  // conversation) is outside the presence audience.
  belal.privacy.showOnlineStatus = true;
  belal.privacy.showLastSeen = true;
  store.follows = [];
  profile = await userService.getPublicProfile(B, A);
  assert.equal(profile.online, undefined);
  assert.equal(profile.lastSeen, undefined);

  // Mutual partner: offline + lastSeen (no live socket in tests).
  follow(B, A, 11);
  follow(A, B, 12);
  profile = await userService.getPublicProfile(B, A);
  assert.equal(profile.online, false);
  assert.equal(profile.lastSeen, at(5).toISOString());
  assert.equal(profile.lastSeenAt, undefined);

  // showLastSeen off: online flag only.
  belal.privacy.showLastSeen = false;
  profile = await userService.getPublicProfile(B, A);
  assert.equal(profile.online, false);
  assert.equal(profile.lastSeen, undefined);

  // Conversation partner (not mutual) is in the audience too.
  belal.privacy.showLastSeen = true;
  store.follows = [];
  const conv = '507f1f77bcf86cd799439040';
  store.participants = [
    { _id: nextId(), conversationId: conv, userId: A, leftAt: null },
    { _id: nextId(), conversationId: conv, userId: B, leftAt: null },
  ];
  profile = await userService.getPublicProfile(B, A);
  assert.equal(profile.online, false);
  assert.equal(profile.lastSeen, at(5).toISOString());

  // Anonymous viewer never gets presence.
  profile = await userService.getPublicProfile(B, null);
  assert.equal(profile.online, undefined);
  assert.equal(profile.lastSeen, undefined);
});

test('toggleFollow: block is 403 both ways, banned 404, self 400, username works', async () => {
  block(A, B);
  await assert.rejects(
    () => userService.toggleFollow(A, B),
    (err) => err.statusCode === 403 && err.code === 'BLOCKED_BY_YOU'
  );
  store.blocks = [];
  block(B, A);
  await assert.rejects(
    () => userService.toggleFollow(A, B),
    (err) => err.statusCode === 403 && err.code === 'FOLLOW_UNAVAILABLE'
  );
  store.blocks = [];
  await assert.rejects(() => userService.toggleFollow(A, C), is404);
  await assert.rejects(
    () => userService.toggleFollow(A, A),
    (err) => err.statusCode === 400 && err.code === 'SELF_FOLLOW'
  );

  const result = await userService.toggleFollow(A, 'belal');
  assert.equal(result.following, true);
  assert.equal(userById(A).stats.followingCount, 1);
  assert.equal(userById(B).stats.followersCount, 1);

  // Counters are guarded at zero even if they had drifted.
  userById(A).stats.followingCount = 0;
  userById(B).stats.followersCount = 0;
  const undone = await userService.toggleFollow(A, B);
  assert.equal(undone.following, false);
  assert.equal(userById(A).stats.followingCount, 0);
  assert.equal(userById(B).stats.followersCount, 0);
});

test('toggleBlock: removes follows both ways, guarded counters, follow notifications', async () => {
  follow(A, B, 11);
  follow(B, A, 12);
  userById(A).stats.followingCount = 1;
  userById(A).stats.followersCount = 1;
  userById(B).stats.followingCount = 1;
  userById(B).stats.followersCount = 0; // drifted: must not go negative
  store.notifications.push(
    { _id: nextId(), recipientId: B, actorId: A, type: 'follow', isRead: false },
    { _id: nextId(), recipientId: A, actorId: B, type: 'follow_back', isRead: false },
    { _id: nextId(), recipientId: B, actorId: F, type: 'follow', isRead: false },
    { _id: nextId(), recipientId: B, actorId: A, type: 'comment', isRead: false }
  );

  const result = await userService.toggleBlock(A, 'belal');
  assert.deepEqual(
    { blocked: result.blocked, isBlocked: result.isBlocked, removedFollows: result.removedFollows },
    { blocked: true, isBlocked: true, removedFollows: 2 }
  );
  assert.equal(store.follows.length, 0);
  assert.equal(userById(A).stats.followingCount, 0);
  assert.equal(userById(A).stats.followersCount, 0);
  assert.equal(userById(B).stats.followingCount, 0);
  assert.equal(userById(B).stats.followersCount, 0);
  assert.deepEqual(
    store.notifications.map((n) => `${n.type}:${n.actorId === F ? 'F' : 'A'}`).sort(),
    ['comment:A', 'follow:F'],
    'only the pair follow/follow_back notifications are deleted'
  );

  const unblocked = await userService.toggleBlock(A, B);
  assert.deepEqual(unblocked, { blocked: false, isBlocked: false });
  assert.equal(store.follows.length, 0, 'unblock does not restore follows');

  await assert.rejects(
    () => userService.toggleBlock(A, A),
    (err) => err.statusCode === 400 && err.code === 'SELF_BLOCK'
  );
  await assert.rejects(() => userService.toggleBlock(A, 'ghostuser'), is404);
});

test('checkUsername: invalid/reserved/taken/history/own + cooldown info', async () => {
  userById(F).usernameHistory = [{ username: 'oldfarhana', changedAt: at(1) }];
  assert.equal((await userService.checkUsername('ab')).reason, 'invalid');
  assert.equal((await userService.checkUsername('Bad Name!')).reason, 'invalid');
  assert.equal((await userService.checkUsername('admin')).reason, 'reserved');
  assert.equal((await userService.checkUsername('belal')).reason, 'taken');
  assert.equal((await userService.checkUsername('oldfarhana')).reason, 'taken');

  const own = await userService.checkUsername('viewer', { id: A, role: 'member' });
  assert.equal(own.available, true);
  assert.equal(own.isOwn, true);
  assert.equal(own.canChangeUsername, true);

  const free = await userService.checkUsername('newreader', { id: A, role: 'member' });
  assert.equal(free.available, true);
  assert.equal(free.reason, null);

  userById(A).usernameChangedAt = new Date();
  const cooling = await userService.checkUsername('another', { id: A, role: 'member' });
  assert.equal(cooling.canChangeUsername, false);
  assert.ok(cooling.nextUsernameChangeAt > new Date());
});

test('updateOwnProfile: username cooldown, history, reserved/taken guards', async () => {
  const renamed = await userService.updateOwnProfile(A, { username: 'reader.one' });
  assert.equal(renamed.username, 'reader.one');
  assert.ok(renamed.usernameChangedAt instanceof Date);
  assert.ok(renamed.nextUsernameChangeAt > new Date());
  assert.deepEqual(userById(A).usernameHistory.map((h) => h.username), ['viewer']);
  // Old username stays reserved for everyone else.
  assert.equal((await userService.checkUsername('viewer')).reason, 'taken');

  await assert.rejects(
    () => userService.updateOwnProfile(A, { username: 'reader.two' }),
    (err) => err.statusCode === 429 && err.code === 'USERNAME_CHANGE_COOLDOWN'
  );
  // Same-name save is a no-op, not a cooldown violation.
  const noop = await userService.updateOwnProfile(A, { username: 'reader.one', bio: 'hi' });
  assert.equal(noop.bio, 'hi');

  userById(A).usernameChangedAt = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
  await assert.rejects(
    () => userService.updateOwnProfile(A, { username: 'admin' }),
    (err) => err.statusCode === 400 && err.code === 'USERNAME_RESERVED'
  );
  await assert.rejects(
    () => userService.updateOwnProfile(A, { username: 'belal' }),
    (err) => err.statusCode === 409 && err.code === 'USERNAME_TAKEN'
  );
  const again = await userService.updateOwnProfile(A, { username: 'reader.two' });
  assert.equal(again.username, 'reader.two');
  assert.deepEqual(
    userById(A).usernameHistory.map((h) => h.username),
    ['viewer', 'reader.one']
  );
});

test('profile media: Cloudinary upload replaces + deletes old, remove cleans up', async () => {
  userById(A).avatarUrl = `https://res.cloudinary.com/demo/image/upload/v1/pathshala-cbs/profiles/${A}/old.jpg`;
  userById(A).avatarPublicId = `pathshala-cbs/profiles/${A}/old`;

  const uploaded = await userService.uploadProfileMedia(
    A,
    { buffer: Buffer.from('fake-png') },
    'avatar'
  );
  assert.equal(uploaded.kind, 'avatar');
  assert.match(uploaded.url, /^https:\/\/res\.cloudinary\.com\//);
  assert.equal(store.cloudinaryUploads[0].folder, `pathshala-cbs/profiles/${A}`);
  assert.equal(store.cloudinaryUploads[0].transformation[0].width, 512);
  assert.deepEqual(store.cloudinaryDeletes, [`pathshala-cbs/profiles/${A}/old`]);
  assert.equal(userById(A).avatarUrl, uploaded.url);
  assert.equal(userById(A).avatarPublicId, uploaded.publicId);

  const removed = await userService.removeProfileMedia(A, 'avatar');
  assert.equal(removed.removed, true);
  assert.equal(userById(A).avatarUrl, '');
  assert.equal(userById(A).avatarPublicId, '');
  assert.deepEqual(store.cloudinaryDeletes, [
    `pathshala-cbs/profiles/${A}/old`,
    uploaded.publicId,
  ]);

  await assert.rejects(
    () => userService.uploadProfileMedia(A, { buffer: Buffer.from('x') }, 'banner'),
    (err) => err.statusCode === 400 && err.code === 'INVALID_MEDIA_KIND'
  );
  await assert.rejects(
    () => userService.uploadProfileMedia(A, null, 'cover'),
    (err) => err.statusCode === 400 && err.code === 'NO_IMAGE'
  );

  // Clearing via PATCH profile also deletes the Cloudinary image.
  userById(A).coverUrl = `https://res.cloudinary.com/demo/image/upload/v1/pathshala-cbs/profiles/${A}/cover1.jpg`;
  userById(A).coverPublicId = `pathshala-cbs/profiles/${A}/cover1`;
  await userService.updateOwnProfile(A, { coverUrl: '' });
  assert.equal(userById(A).coverPublicId, '');
  assert.ok(store.cloudinaryDeletes.includes(`pathshala-cbs/profiles/${A}/cover1`));
});

test('reading lists: privacy flag, private shelf, block/banned, cursor pages', async () => {
  store.readingLists.push(
    { _id: nextId(), ownerId: B, shelf: 'reading', isPublic: true },
    { _id: nextId(), ownerId: B, shelf: 'favorite', isPublic: false }
  );
  for (let i = 0; i < 3; i += 1) {
    store.readingItems.push({
      _id: nextId(), ownerId: B, shelf: 'reading',
      title: `Book ${i}`, author: 'Writer', genre: 'novel', createdAt: at(50 + i),
    });
  }
  store.readingItems.push({
    _id: nextId(), ownerId: B, shelf: 'favorite',
    title: 'Secret', author: 'Writer', genre: 'novel', createdAt: at(60),
  });

  const page1 = await userService.listUserReadingLists(B, { id: A, role: 'member' }, { limit: 2 });
  assert.equal(page1.items.length, 2);
  assert.equal(page1.total, 3, 'private shelf items excluded');
  assert.equal(page1.shelfCounts.reading, 3);
  assert.equal(page1.hasMore, true);
  const page2 = await userService.listUserReadingLists(
    B, { id: A, role: 'member' }, { limit: 2, cursor: page1.nextCursor }
  );
  assert.equal(page2.items.length, 1);
  assert.equal(page2.hasMore, false);

  const own = await userService.listUserReadingLists(B, { id: B, role: 'member' }, {});
  assert.equal(own.total, 4, 'owner sees private shelf too');

  userById(B).privacy.showReadingLists = false;
  await assert.rejects(
    () => userService.listUserReadingLists(B, { id: A, role: 'member' }, {}),
    (err) => err.statusCode === 403 && err.code === 'READING_LISTS_PRIVATE'
  );
  userById(B).privacy.showReadingLists = true;

  block(B, A);
  await assert.rejects(
    () => userService.listUserReadingLists(B, { id: A, role: 'member' }, {}),
    is404
  );
  await assert.rejects(() => userService.listUserReadingLists(C, null, {}), is404);
});

test('reviews by user: cursor pagination, genre, block/banned hidden', async () => {
  for (let i = 0; i < 3; i += 1) {
    store.reviews.push({
      _id: nextId(), authorId: B, bookTitle: `Book ${i}`, bookAuthor: 'Writer',
      genre: i === 2 ? 'poetry' : 'novel', rating: 5, review: 'great',
      deletedAt: null, createdAt: at(70 + i),
    });
  }
  store.reviews.push({
    _id: nextId(), authorId: B, bookTitle: 'Gone', bookAuthor: 'Writer',
    genre: 'novel', rating: 1, review: 'deleted', deletedAt: at(80), createdAt: at(73),
  });

  const page1 = await userService.listUserReviews('belal', null, { limit: 2 });
  assert.equal(page1.total, 3);
  assert.equal(page1.items[0].bookTitle, 'Book 2');
  assert.equal(page1.items[0].authorId.username, 'belal');
  const page2 = await userService.listUserReviews(B, null, { limit: 2, cursor: page1.nextCursor });
  assert.deepEqual(page2.items.map((r) => r.bookTitle), ['Book 0']);

  const poetry = await userService.listUserReviews(B, null, { genre: 'poetry' });
  assert.equal(poetry.total, 1);

  block(A, B);
  await assert.rejects(
    () => userService.listUserReviews(B, { id: A, role: 'member' }, {}),
    is404
  );
  await assert.rejects(() => userService.listUserReviews(D, null, {}), is404);
});

test('followers/following: cursor pages, block + banned filtered, followState', async () => {
  follow(F, B, 81);
  follow(G, B, 82);
  follow(C, B, 83); // banned follower: hidden
  follow(A, B, 84);
  follow(B, F, 85);
  follow(B, G, 86);
  block(A, G); // viewer blocked G: hidden from both lists

  const page1 = await userService.listFollowRelations(B, { id: A, role: 'member' }, {
    relation: 'followers', limit: 2,
  });
  assert.deepEqual(page1.items.map((u) => u.username), ['viewer', 'farhana']);
  assert.equal(page1.total, 2);
  assert.equal(page1.hasMore, false);
  const farhana = page1.items.find((u) => u.username === 'farhana');
  assert.deepEqual(farhana.followState, {
    isFollowing: false, followsMe: false, isMutual: false,
  });
  assert.equal(farhana.isBlocked, false);

  follow(A, F, 87);
  const following = await userService.listFollowRelations(B, { id: A, role: 'member' }, {
    relation: 'following', limit: 10,
  });
  assert.deepEqual(following.items.map((u) => u.username), ['farhana']);
  assert.equal(following.items[0].followState.isFollowing, true);

  // Cursor walk over an unfiltered (anonymous) list.
  const anon1 = await userService.listFollowRelations(B, null, { relation: 'followers', limit: 2 });
  assert.equal(anon1.items.length, 2);
  assert.equal(anon1.hasMore, true);
  const anon2 = await userService.listFollowRelations(B, null, {
    relation: 'followers', limit: 2, cursor: anon1.nextCursor,
  });
  const seen = [...anon1.items, ...anon2.items].map((u) => u.username);
  assert.equal(new Set(seen).size, seen.length, 'no repeats across cursor pages');
  assert.ok(!seen.includes('banneduser'));
});

test('reactionsReceived: comment toggle inc/dec, self-reaction excluded', async () => {
  const post = {
    _id: POST, authorId: B, status: 'published', visibility: 'public',
    reactionCount: 0,
  };
  const comment = { _id: COMMENT, postId: POST, authorId: B, reactionCount: 0 };
  patch(Post, 'findOne', () => query(() => post));
  patch(Comment, 'findOne', () => query(() => comment));
  patch(Comment, 'updateOne', async (_f, update) => {
    applyUpdate(comment, update);
    return { modifiedCount: 1 };
  });
  try {
    const on = await commentService.toggleReaction(COMMENT, { id: A, role: 'member' }, 'love');
    assert.equal(on.reacted, true);
    assert.equal(userById(B).stats.reactionsReceived, 1);

    const off = await commentService.toggleReaction(COMMENT, { id: A, role: 'member' }, 'love');
    assert.equal(off.reacted, false);
    assert.equal(userById(B).stats.reactionsReceived, 0);

    await commentService.toggleReaction(COMMENT, { id: B, role: 'member' }, 'like');
    assert.equal(userById(B).stats.reactionsReceived, 0, 'self-reaction never counts');
  } finally {
    // restore the three patches added above
    for (let i = 0; i < 3; i += 1) {
      const [model, method, original] = originals.pop();
      model[method] = original;
    }
  }
});

test('reactionsReceived: post delete decrements, admin restore re-increments', async () => {
  store.reactions.push(
    { _id: nextId(), postId: POST, userId: A, type: 'like' },
    { _id: nextId(), postId: POST, userId: F, type: 'love' },
    { _id: nextId(), postId: POST, userId: B, type: 'like' } // self: excluded
  );
  userById(B).stats.reactionsReceived = 2;
  userById(B).stats.postsCount = 1;
  const post = {
    _id: POST, authorId: B, status: 'published', deletedAt: null, isPinned: false,
    async save() { return this; },
    toObject() { return { _id: this._id, deletedAt: this.deletedAt }; },
  };
  patch(Post, 'findOne', async () => post);
  patch(Post, 'findById', async () => post);
  try {
    await postService.deletePost(POST, { id: B, role: 'member' });
    assert.equal(userById(B).stats.reactionsReceived, 0);
    assert.equal(userById(B).stats.postsCount, 0);

    await adminService.moderatePost({ id: MOD, role: 'admin' }, POST, 'restore', '', '');
    assert.equal(userById(B).stats.reactionsReceived, 2);
    assert.equal(userById(B).stats.postsCount, 1);

    await adminService.moderatePost({ id: MOD, role: 'admin' }, POST, 'remove', 'spam', '');
    assert.equal(userById(B).stats.reactionsReceived, 0);
  } finally {
    for (let i = 0; i < 2; i += 1) {
      const [model, method, original] = originals.pop();
      model[method] = original;
    }
  }
});

test('reactionsReceived: comment delete tree decrements, admin restore re-increments', async () => {
  const REPLY = '507f1f77bcf86cd799439031';
  userById(B).stats.reactionsReceived = 3;
  userById(B).stats.commentsCount = 1;
  userById(F).stats.reactionsReceived = 1;
  userById(F).stats.commentsCount = 1;
  store.commentReactions.push(
    { _id: nextId(), commentId: COMMENT, userId: A, type: 'like' },
    { _id: nextId(), commentId: COMMENT, userId: F, type: 'love' },
    { _id: nextId(), commentId: COMMENT, userId: B, type: 'like' }, // self
    { _id: nextId(), commentId: REPLY, userId: B, type: 'like' }
  );
  const parent = {
    _id: COMMENT, postId: POST, authorId: B, parentCommentId: null, deletedAt: null,
    async save() { return this; },
    toObject() { return { _id: this._id, deletedAt: this.deletedAt }; },
  };
  let findCalls = 0;
  patch(Comment, 'findOne', async () => parent);
  patch(Comment, 'findById', async () => parent);
  patch(Comment, 'find', () =>
    query(() => (findCalls++ === 0
      ? [{ _id: REPLY, authorId: F, parentCommentId: COMMENT }]
      : [])));
  patch(Comment, 'updateMany', async () => ({ modifiedCount: 1 }));
  patch(Comment, 'updateOne', async () => ({ modifiedCount: 1 }));
  patch(Post, 'updateOne', async () => ({ modifiedCount: 1 }));
  patch(Post, 'findById', () => query(() => ({ groupId: null })));
  try {
    const result = await commentService.deleteComment(COMMENT, { id: B, role: 'member' });
    assert.equal(result.deletedCount, 2);
    assert.equal(userById(B).stats.reactionsReceived, 1, '3 - 2 countable on parent');
    assert.equal(userById(F).stats.reactionsReceived, 0, 'reply reaction removed');

    await adminService.moderateComment({ id: MOD, role: 'admin' }, COMMENT, 'restore', '', '');
    assert.equal(userById(B).stats.reactionsReceived, 3, 'parent reactions count again');
    assert.equal(userById(F).stats.reactionsReceived, 0, 'reply stays removed');
  } finally {
    for (let i = 0; i < 7; i += 1) {
      const [model, method, original] = originals.pop();
      model[method] = original;
    }
  }
});

test('auth/me payload: location, full privacy, createdAt; no secrets', () => {
  const safe = toSafeAuthUser({
    ...userById(B),
    email: 'belal@example.com',
    passwordHash: 'x',
    googleId: 'g1',
  });
  assert.equal(safe.location, 'Rajshahi');
  assert.equal(safe.privacy.showLocation, false);
  assert.equal(safe.privacy.readReceipts, false);
  assert.ok(safe.createdAt instanceof Date);
  assert.equal(safe.email, undefined);
  assert.equal(safe.passwordHash, undefined);
  assert.equal(safe.googleId, undefined);
  assert.equal(safe.avatarPublicId, undefined);
});

test('validators: profile image URLs must be https; list query defaults', () => {
  assert.equal(
    updateProfileSchema.safeParse({ avatarUrl: 'http://example.com/a.jpg' }).success,
    false
  );
  assert.equal(
    updateProfileSchema.safeParse({ avatarUrl: 'javascript:alert(1)' }).success,
    false
  );
  assert.equal(
    updateProfileSchema.safeParse({
      avatarUrl: 'https://res.cloudinary.com/demo/image/upload/a.jpg',
    }).success,
    true
  );
  assert.equal(updateProfileSchema.safeParse({ avatarUrl: '' }).success, true);
  assert.deepEqual(profileListQuerySchema.parse({}), { page: 1, limit: 20 });
});

test('routes: check-username, sub-resources, media upload/remove, auth/me', async () => {
  const { baseUrl, close } = await startTestServer();
  const token = signAccessToken({ _id: A, role: 'member', status: 'active' });
  const auth = { Authorization: `Bearer ${token}` };
  try {
    // Not shadowed by GET /:id
    let res = await fetch(`${baseUrl}/api/v1/users/check-username?username=admin`);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).reason, 'reserved');

    res = await fetch(`${baseUrl}/api/v1/users/banneduser`);
    assert.equal(res.status, 404);

    follow(F, B, 91);
    res = await fetch(`${baseUrl}/api/v1/users/belal/followers`, { headers: auth });
    assert.equal(res.status, 200);
    assert.deepEqual((await res.json()).items.map((u) => u.username), ['farhana']);

    store.reviews.push({
      _id: nextId(), authorId: B, bookTitle: 'পথের পাঁচালী', bookAuthor: 'বিভূতিভূষণ',
      genre: 'novel', rating: 5, review: 'অসাধারণ', deletedAt: null, createdAt: at(95),
    });
    res = await fetch(`${baseUrl}/api/v1/reviews?authorId=belal`);
    assert.equal(res.status, 200);
    assert.equal((await res.json()).total, 1);
    res = await fetch(`${baseUrl}/api/v1/users/belal/reviews`);
    assert.equal((await res.json()).total, 1);

    // Follow while blocked -> 403
    block(B, A);
    res = await fetch(`${baseUrl}/api/v1/users/${B}/follow`, { method: 'POST', headers: auth });
    assert.equal(res.status, 403);
    assert.equal((await res.json()).code, 'FOLLOW_UNAVAILABLE');
    store.blocks = [];

    // Multipart avatar upload -> Cloudinary, then remove.
    const form = new FormData();
    form.append('kind', 'avatar');
    form.append('file', new Blob(['fake-png'], { type: 'image/png' }), 'avatar.png');
    res = await fetch(`${baseUrl}/api/v1/users/profile/media`, {
      method: 'POST', headers: auth, body: form,
    });
    assert.equal(res.status, 201);
    const media = await res.json();
    assert.match(media.avatarUrl, /^https:\/\/res\.cloudinary\.com\//);
    assert.equal(userById(A).avatarUrl, media.avatarUrl);

    res = await fetch(`${baseUrl}/api/v1/users/profile/media/avatar`, {
      method: 'DELETE', headers: auth,
    });
    assert.equal(res.status, 200);
    assert.equal(userById(A).avatarUrl, '');
    assert.ok(store.cloudinaryDeletes.includes(media.publicId));

    // Oversized profile image is a 400, not a 500.
    const bigForm = new FormData();
    bigForm.append('kind', 'cover');
    bigForm.append(
      'file',
      new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'image/png' }),
      'big.png'
    );
    res = await fetch(`${baseUrl}/api/v1/users/profile/media`, {
      method: 'POST', headers: auth, body: bigForm,
    });
    assert.equal(res.status, 400);
    assert.equal((await res.json()).code, 'FILE_TOO_LARGE');

    res = await fetch(`${baseUrl}/api/v1/auth/me`, { headers: auth });
    assert.equal(res.status, 200);
    const { user } = await res.json();
    assert.equal(user.username, 'viewer');
    assert.equal(user.location, 'Rajshahi');
    assert.equal(user.privacy.showReadingLists, true);
    assert.ok(user.createdAt);
  } finally {
    await close();
  }
});
