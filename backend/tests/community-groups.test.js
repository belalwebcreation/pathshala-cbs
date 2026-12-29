import assert from 'node:assert/strict';
import test, { after, before, beforeEach } from 'node:test';
import { setTestEnv, startTestServer } from './helpers.js';

setTestEnv();

/**
 * Community groups (Facebook-style) + private-group post privacy.
 * No-DB: models monkey-patched with an in-memory matcher (same pattern
 * as messaging.mutual-follow.test.js / search lifecycle tests).
 */
const A = '507f1f77bcf86cd799439011'; // owner
const B = '507f1f77bcf86cd799439012'; // member / author
const C = '507f1f77bcf86cd799439013'; // outsider
const D = '507f1f77bcf86cd799439014'; // applicant
const E = '507f1f77bcf86cd799439015'; // invitee / second admin
const viewer = (id, username) => ({ id, role: 'member', username });

const { User } = await import('../src/models/User.js');
const { UserBlock } = await import('../src/models/UserBlock.js');
const { Follow } = await import('../src/models/Follow.js');
const { CommunityGroup } = await import('../src/models/CommunityGroup.js');
const { CommunityGroupMember } = await import('../src/models/CommunityGroupMember.js');
const { Post } = await import('../src/models/Post.js');
const { Comment } = await import('../src/models/Comment.js');
const { CommentReaction } = await import('../src/models/CommentReaction.js');
const { Reaction } = await import('../src/models/Reaction.js');
const { Bookmark } = await import('../src/models/Bookmark.js');
const { CommunitySettings } = await import('../src/models/CommunitySettings.js');
const { Notification } = await import('../src/models/Notification.js');
const { NotificationPreference } = await import('../src/models/NotificationPreference.js');
const { BookReview } = await import('../src/models/BookReview.js');
const { DiscussionCategory } = await import('../src/models/DiscussionCategory.js');
const { communityGroupService } = await import('../src/services/communityGroup.service.js');
const { postService } = await import('../src/services/post.service.js');
const { commentService } = await import('../src/services/comment.service.js');
const { loadViewablePost } = await import('../src/services/feedAccess.service.js');
const { signAccessToken } = await import('../src/services/token.service.js');
const { createPostSchema } = await import('../src/validators/social.validator.js');
const { createCommunityGroupSchema } = await import(
  '../src/validators/communityGroup.validator.js'
);

let store;
let seq;
const nextId = () =>
  `507f1f77bcf86cd79944${String(1000 + ++seq).padStart(4, '0')}`.slice(0, 24);

function resetStore() {
  seq = 0;
  store = {
    users: [A, B, C, D, E].map((id, i) => ({
      _id: id,
      fullName: `Member ${i + 1}`,
      username: `member${i + 1}`,
      avatarUrl: '',
      role: 'member',
      status: 'active',
      deletedAt: null,
      privacy: { allowMessages: true },
      stats: { postsCount: 0, commentsCount: 0 },
    })),
    follows: [],
    blocks: [],
    groups: [],
    members: [],
    posts: [],
    comments: [],
    notifications: [],
    bookmarks: [],
    reactions: [],
  };
}

function matches(doc, query) {
  return Object.entries(query || {}).every(([key, cond]) => {
    if (key === '$or') return cond.some((sub) => matches(doc, sub));
    if (key === '$and') return cond.every((sub) => matches(doc, sub));
    if (key === '$text') return false; // force search regex fallback
    const value = doc[key];
    if (cond && typeof cond === 'object' && !(cond instanceof RegExp) && !(cond instanceof Date)) {
      if ('$in' in cond) return cond.$in.map(String).includes(String(value));
      if ('$nin' in cond) return !cond.$nin.map(String).includes(String(value));
      if ('$ne' in cond) return String(value) !== String(cond.$ne);
      if ('$regex' in cond) {
        return typeof value === 'string' && new RegExp(cond.$regex, cond.$options || '').test(value);
      }
      if ('$gt' in cond) return new Date(value) > new Date(cond.$gt);
      if ('$lt' in cond) return new Date(value) < new Date(cond.$lt);
      return true;
    }
    if (cond instanceof RegExp) return typeof value === 'string' && cond.test(value);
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
    this.skipN = 0;
    this.limitN = null;
    this.populatePaths = [];
  }
  select() { return this; }
  sort(spec) { this.sortSpec = spec; return this; }
  skip(n) { this.skipN = n; return this; }
  limit(n) { this.limitN = n; return this; }
  populate(path) {
    this.populatePaths.push(typeof path === 'string' ? path : path.path);
    return this;
  }
  async lean() {
    let rows = this.rows.map(clone);
    if (this.sortSpec) {
      const entries = Object.entries(this.sortSpec);
      rows.sort((x, y) => {
        for (const [key, dir] of entries) {
          const xv = x[key] instanceof Object ? String(x[key]) : x[key];
          const yv = y[key] instanceof Object ? String(y[key]) : y[key];
          if (xv < yv) return -1 * dir;
          if (xv > yv) return 1 * dir;
        }
        return 0;
      });
    }
    if (this.skipN) rows = rows.slice(this.skipN);
    if (this.limitN != null) rows = rows.slice(0, this.limitN);
    for (const row of rows) {
      for (const path of this.populatePaths) {
        if (path === 'authorId' || path === 'user') {
          const user = store.users.find((u) => String(u._id) === String(row[path]));
          if (user) row[path] = clone(user);
        } else if (path === 'mediaIds') {
          row.mediaIds = [];
        }
      }
    }
    return this.single ? rows[0] || null : rows;
  }
  then(res, rej) { return this.lean().then(res, rej); }
}

function applyUpdate(row, update) {
  for (const [key, value] of Object.entries(update.$set || {})) row[key] = value;
  for (const [key, value] of Object.entries(update.$inc || {})) {
    const parts = key.split('.');
    let target = row;
    for (const part of parts.slice(0, -1)) target = target[part] ||= {};
    target[parts.at(-1)] = (target[parts.at(-1)] || 0) + value;
  }
  row.updatedAt = new Date().toISOString();
}

function patchCollection(model, key, defaults = {}) {
  const rows = () => store[key];
  model.find = (filter = {}) => new Query(rows().filter((r) => matches(r, filter)));
  model.findOne = (filter = {}) =>
    new Query(rows().filter((r) => matches(r, filter)).slice(0, 1), { single: true });
  model.findById = (id) =>
    new Query(rows().filter((r) => String(r._id) === String(id)).slice(0, 1), { single: true });
  model.create = async (doc) => {
    const created = {
      _id: nextId(),
      createdAt: new Date(Date.now() + seq).toISOString(),
      updatedAt: new Date().toISOString(),
      ...defaults,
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
  model.deleteOne = async (filter) => {
    const idx = rows().findIndex((r) => matches(r, filter));
    if (idx >= 0) rows().splice(idx, 1);
    return { deletedCount: idx >= 0 ? 1 : 0 };
  };
  model.findOneAndUpdate = (filter, update) => {
    const row = rows().find((r) => matches(r, filter));
    if (row) applyUpdate(row, update);
    return new Query(row ? [row] : [], { single: true });
  };
  model.findOneAndDelete = async (filter) => {
    const idx = rows().findIndex((r) => matches(r, filter));
    return idx >= 0 ? clone(rows().splice(idx, 1)[0]) : null;
  };
}

patchCollection(User, 'users');
patchCollection(UserBlock, 'blocks');
patchCollection(Follow, 'follows');
patchCollection(CommunityGroup, 'groups', { memberCount: 1, deletedAt: null });
patchCollection(CommunityGroupMember, 'members', {
  role: 'member', status: 'active', notificationSetting: 'all', joinedAt: null,
});
patchCollection(Post, 'posts', {
  mediaIds: [], pinnedInGroup: false, isPinned: false, deletedAt: null,
  reactionCounts: {}, totalReactions: 0, commentCount: 0,
});
patchCollection(Comment, 'comments', { deletedAt: null, mentions: [] });
patchCollection(Notification, 'notifications');
patchCollection(Bookmark, 'bookmarks');
patchCollection(Reaction, 'reactions');
CommentReaction.find = () => new Query([]);
CommunitySettings.findOne = () => new Query([], { single: true });
NotificationPreference.findOne = () => new Query([], { single: true });
Notification.findOneAndUpdate = () => new Query([], { single: true });
BookReview.find = () => new Query([]);
DiscussionCategory.find = () => new Query([]);
Post.aggregate = async (pipeline) => {
  const match = pipeline[0].$match;
  const byAuthor = new Map();
  for (const post of store.posts.filter((p) => matches(p, match))) {
    byAuthor.set(String(post.authorId), (byAuthor.get(String(post.authorId)) || 0) + 1);
  }
  return [...byAuthor].map(([authorId, count]) => ({ _id: authorId, count }));
};

let server;
before(async () => {
  resetStore();
  server = await startTestServer();
});
after(async () => {
  await server.close();
});
beforeEach(resetStore);

const auth = (id) => ({
  Authorization: `Bearer ${signAccessToken({ _id: id, role: 'member', status: 'active' })}`,
});

async function makeGroup({ privacy = 'private', postApproval = false, name = 'Secret Readers' } = {}) {
  const group = await communityGroupService.createGroup(viewer(A, 'member1'), {
    name, privacy, postApproval, description: 'hidden description', rules: 'be kind',
  });
  return group;
}
function addMember(groupId, userId, role = 'member', status = 'active') {
  store.members.push({
    _id: nextId(), group: groupId, user: userId, role, status,
    joinedAt: new Date().toISOString(), notificationSetting: 'all',
    createdAt: new Date().toISOString(),
  });
  const group = store.groups.find((g) => String(g._id) === String(groupId));
  if (group && status === 'active') group.memberCount += 1;
}

test('create group: slug auto, owner active, duplicate slug 409, discover hides private', async () => {
  const group = await makeGroup();
  assert.equal(group.slug, 'secret-readers');
  assert.equal(group.myRole, 'owner');
  assert.equal(group.myStatus, 'active');
  assert.equal(group.isMember, true);
  assert.equal(group.memberCount, 1);

  await assert.rejects(
    () => communityGroupService.createGroup(viewer(B, 'member2'), {
      name: 'Other', slug: 'secret-readers', privacy: 'public',
    }),
    (err) => err.statusCode === 409 && err.code === 'GROUP_SLUG_TAKEN'
  );

  const mine = await communityGroupService.listGroups(viewer(A, 'member1'), { scope: 'mine' });
  assert.deepEqual(mine.items.map((g) => g.slug), ['secret-readers']);
  const discover = await communityGroupService.listGroups(viewer(C, 'member3'), { scope: 'discover' });
  assert.equal(discover.items.length, 0, 'private group not discoverable');

  const preview = await communityGroupService.getGroup(viewer(C, 'member3'), 'secret-readers');
  assert.equal(preview.group.preview, true);
  assert.equal(preview.group.name, 'Secret Readers');
  assert.equal(preview.group.memberCount, 1);
  assert.equal(preview.group.description, undefined);
  assert.equal(preview.group.rules, undefined);

  assert.equal(createCommunityGroupSchema.safeParse({ name: 'Ok Group', slug: 'Bad Slug!' }).success, false);
  assert.equal(createCommunityGroupSchema.safeParse({ name: 'Ok Group', privacy: 'hidden' }).success, false);
  // Pending status is not client-settable through the main post API.
  assert.equal(createPostSchema.safeParse({
    content: 'x', category: 'general', status: 'pending',
  }).success, false);
});

test('private group post never leaks to non-member (feed/search/detail/comments/saved/profile/socket)', async () => {
  const group = await makeGroup();
  addMember(group.id, B);
  const { post } = await communityGroupService.createGroupPost(viewer(B, 'member2'), group.slug, {
    content: 'uniqueword private group discussion',
  });
  assert.equal(post.status, 'published');
  assert.equal(String(post.groupId), group.id);

  // Main feed
  const outsiderFeed = await postService.listFeed({ viewer: viewer(C, 'member3'), feed: 'all', limit: 20 });
  assert.ok(!outsiderFeed.items.some((p) => String(p._id) === String(post._id)));
  const anonFeed = await postService.listFeed({ viewer: null, feed: 'all', limit: 20 });
  assert.ok(!anonFeed.items.some((p) => String(p._id) === String(post._id)));
  const memberFeed = await postService.listFeed({ viewer: viewer(B, 'member2'), feed: 'all', limit: 20 });
  assert.ok(memberFeed.items.some((p) => String(p._id) === String(post._id)));

  // Profile posts of the author
  const profile = await postService.listFeed({
    viewer: viewer(C, 'member3'), feed: 'all', authorId: B, limit: 20,
  });
  assert.ok(!profile.items.some((p) => String(p._id) === String(post._id)));

  // Detail + socket post-room join check (loadViewablePost)
  await assert.rejects(
    () => postService.getPostById(post._id, viewer(C, 'member3')),
    (err) => err.statusCode === 404
  );
  await assert.rejects(() => postService.getPostById(post._id, null), (err) => err.statusCode === 404);
  await assert.rejects(
    () => loadViewablePost(post._id, viewer(C, 'member3')),
    (err) => err.statusCode === 404
  );
  const detail = await postService.getPostById(post._id, viewer(B, 'member2'));
  assert.equal(String(detail._id), String(post._id));

  // Comments list/create, bookmark, share
  await assert.rejects(
    () => commentService.listByPost(post._id, { viewer: viewer(C, 'member3') }),
    (err) => err.statusCode === 404
  );
  await assert.rejects(
    () => commentService.createComment(post._id, viewer(C, 'member3'), 'hi'),
    (err) => err.statusCode === 404
  );
  await assert.rejects(
    () => postService.toggleBookmark(post._id, viewer(C, 'member3')),
    (err) => err.statusCode === 404
  );
  await assert.rejects(
    () => postService.sharePost(post._id, viewer(C, 'member3')),
    (err) => err.statusCode === 404
  );
  const memberComments = await commentService.listByPost(post._id, { viewer: viewer(B, 'member2') });
  assert.equal(memberComments.items.length, 0);

  // Saved/bookmarks list: even a pre-existing bookmark row stays hidden
  store.bookmarks.push({ _id: nextId(), userId: C, postId: post._id, createdAt: new Date().toISOString() });
  store.bookmarks.push({ _id: nextId(), userId: B, postId: post._id, createdAt: new Date().toISOString() });
  const outsiderSaved = await postService.listFeed({ viewer: viewer(C, 'member3'), feed: 'saved', limit: 20 });
  assert.ok(!outsiderSaved.items.some((p) => String(p._id) === String(post._id)));
  const memberSaved = await postService.listFeed({ viewer: viewer(B, 'member2'), feed: 'saved', limit: 20 });
  assert.ok(memberSaved.items.some((p) => String(p._id) === String(post._id)));

  // Group surfaces
  await assert.rejects(
    () => communityGroupService.listPosts(viewer(C, 'member3'), group.slug, {}),
    (err) => err.statusCode === 403 && err.code === 'GROUP_PRIVATE'
  );
  await assert.rejects(
    () => communityGroupService.listMembers(viewer(C, 'member3'), group.slug, {}),
    (err) => err.statusCode === 403 && err.code === 'GROUP_PRIVATE'
  );

  // Search over HTTP
  const searchAs = async (id) => {
    const res = await fetch(`${server.baseUrl}/api/v1/search?q=uniqueword`, {
      headers: auth(id),
    });
    assert.equal(res.status, 200);
    return res.json();
  };
  const outsiderSearch = await searchAs(C);
  assert.ok(!outsiderSearch.posts.some((p) => String(p._id) === String(post._id)));
  const memberSearch = await searchAs(B);
  assert.ok(memberSearch.posts.some((p) => String(p._id) === String(post._id)));
});

test('public group post is visible to outsiders and anonymous feed', async () => {
  const group = await makeGroup({ privacy: 'public', name: 'Open Readers' });
  addMember(group.id, B);
  const { post } = await communityGroupService.createGroupPost(viewer(B, 'member2'), group.slug, {
    content: 'open group hello',
  });
  const anonFeed = await postService.listFeed({ viewer: null, feed: 'all', limit: 20 });
  assert.ok(anonFeed.items.some((p) => String(p._id) === String(post._id)));
  const detail = await postService.getPostById(post._id, viewer(C, 'member3'));
  assert.equal(String(detail._id), String(post._id));
  const members = await communityGroupService.listMembers(viewer(C, 'member3'), group.slug, {});
  assert.equal(members.total, 2);
  const posts = await communityGroupService.listPosts(viewer(C, 'member3'), group.slug, {});
  assert.equal(posts.total, 1);
});

test('private join request flow: pending, admin notified, approve, member notified', async () => {
  const group = await makeGroup();
  const joined = await communityGroupService.joinGroup(viewer(D, 'member4'), group.slug);
  assert.equal(joined.status, 'pending');
  assert.equal(joined.group.preview, true);

  const adminNotes = store.notifications.filter(
    (n) => n.type === 'community_group_join_request' && String(n.recipientId) === A
  );
  assert.equal(adminNotes.length, 1);

  // Pending member still cannot see group posts/members.
  await assert.rejects(
    () => communityGroupService.listPosts(viewer(D, 'member4'), group.slug, {}),
    (err) => err.code === 'GROUP_PRIVATE'
  );
  await assert.rejects(
    () => communityGroupService.listMembers(viewer(D, 'member4'), group.slug, { status: 'pending' }),
    (err) => err.statusCode === 403
  );

  const queue = await communityGroupService.listMembers(viewer(A, 'member1'), group.slug, { status: 'pending' });
  assert.deepEqual(queue.items.map((m) => m.user.id), [D]);

  const approved = await communityGroupService.updateMember(
    viewer(A, 'member1'), group.slug, D, { status: 'active' }
  );
  assert.equal(approved.member.status, 'active');
  assert.ok(approved.member.joinedAt);
  assert.equal(store.groups[0].memberCount, 2);
  const memberNotes = store.notifications.filter(
    (n) => n.type === 'community_group_approved' && String(n.recipientId) === D
  );
  assert.equal(memberNotes.length, 1);

  const posts = await communityGroupService.listPosts(viewer(D, 'member4'), group.slug, {});
  assert.equal(posts.total, 0);
  const again = await communityGroupService.joinGroup(viewer(D, 'member4'), group.slug);
  assert.equal(again.alreadyMember, true);
});

test('ban removes access everywhere and hierarchy is enforced', async () => {
  const group = await makeGroup();
  addMember(group.id, B);
  addMember(group.id, E);
  const { post } = await communityGroupService.createGroupPost(viewer(B, 'member2'), group.slug, {
    content: 'member post before ban',
  });

  // Promote B and E to admin; B cannot act on equal-role E or owner A.
  await communityGroupService.updateMember(viewer(A, 'member1'), group.slug, B, { role: 'admin' });
  await communityGroupService.updateMember(viewer(A, 'member1'), group.slug, E, { role: 'admin' });
  await assert.rejects(
    () => communityGroupService.updateMember(viewer(B, 'member2'), group.slug, E, { status: 'banned' }),
    (err) => err.code === 'GROUP_ROLE_HIERARCHY'
  );
  await assert.rejects(
    () => communityGroupService.removeMember(viewer(B, 'member2'), group.slug, A),
    (err) => err.code === 'GROUP_OWNER_IMMUTABLE'
  );

  await communityGroupService.updateMember(viewer(A, 'member1'), group.slug, B, { status: 'banned' });
  // Even the author loses access to their own private-group post.
  await assert.rejects(
    () => postService.getPostById(post._id, viewer(B, 'member2')),
    (err) => err.statusCode === 404
  );
  const feed = await postService.listFeed({ viewer: viewer(B, 'member2'), feed: 'all', limit: 20 });
  assert.ok(!feed.items.some((p) => String(p._id) === String(post._id)));
  await assert.rejects(
    () => communityGroupService.joinGroup(viewer(B, 'member2'), group.slug),
    (err) => err.code === 'GROUP_BANNED'
  );
  await assert.rejects(
    () => communityGroupService.createGroupPost(viewer(B, 'member2'), group.slug, { content: 'x' }),
    (err) => err.code === 'GROUP_BANNED'
  );
});

test('post approval: pending hidden, author sees own, admin approves', async () => {
  const group = await makeGroup({ privacy: 'public', postApproval: true, name: 'Moderated Readers' });
  addMember(group.id, B);
  const { post } = await communityGroupService.createGroupPost(viewer(B, 'member2'), group.slug, {
    content: 'awaiting approval post',
  });
  assert.equal(post.status, 'pending');

  const feed = await postService.listFeed({ viewer: viewer(C, 'member3'), feed: 'all', limit: 20 });
  assert.ok(!feed.items.some((p) => String(p._id) === String(post._id)));
  await assert.rejects(
    () => postService.getPostById(post._id, viewer(C, 'member3')),
    (err) => err.statusCode === 404
  );
  // Author cannot self-publish around approval via the main post API.
  await assert.rejects(
    () => postService.updatePost(post._id, viewer(B, 'member2'), { status: 'published' }),
    (err) => err.code === 'GROUP_POST_APPROVAL_REQUIRED'
  );

  const ownList = await communityGroupService.listPosts(viewer(B, 'member2'), group.slug, {});
  assert.ok(ownList.items.some((p) => String(p._id) === String(post._id)));
  const outsiderList = await communityGroupService.listPosts(viewer(C, 'member3'), group.slug, {});
  assert.ok(!outsiderList.items.some((p) => String(p._id) === String(post._id)));
  const queue = await communityGroupService.listPosts(viewer(A, 'member1'), group.slug, { status: 'pending' });
  assert.deepEqual(queue.items.map((p) => String(p._id)), [String(post._id)]);

  const approved = await communityGroupService.approveGroupPost(viewer(A, 'member1'), group.slug, post._id);
  assert.equal(approved.post.status, 'published');
  const feedAfter = await postService.listFeed({ viewer: viewer(C, 'member3'), feed: 'all', limit: 20 });
  assert.ok(feedAfter.items.some((p) => String(p._id) === String(post._id)));
  assert.ok(store.notifications.some(
    (n) => n.type === 'group_update' && String(n.recipientId) === B
  ));
});

test('invite flow, pin, owner leave/transfer rules', async () => {
  const group = await makeGroup();
  addMember(group.id, B);

  const invited = await communityGroupService.inviteMembers(viewer(A, 'member1'), group.slug, [E, B]);
  assert.deepEqual(invited.invited, [E]);
  assert.deepEqual(invited.skipped, [{ userId: B, reason: 'already_active' }]);
  assert.ok(store.notifications.some(
    (n) => n.type === 'community_group_invite' && String(n.recipientId) === E
  ));
  const joined = await communityGroupService.joinGroup(viewer(E, 'member5'), group.slug);
  assert.equal(joined.status, 'active');

  const { post } = await communityGroupService.createGroupPost(viewer(B, 'member2'), group.slug, {
    content: 'pin me',
  });
  await assert.rejects(
    () => communityGroupService.pinGroupPost(viewer(B, 'member2'), group.slug, post._id, true),
    (err) => err.statusCode === 403
  );
  const pinned = await communityGroupService.pinGroupPost(viewer(A, 'member1'), group.slug, post._id, true);
  assert.equal(pinned.pinnedInGroup, true);

  await assert.rejects(
    () => communityGroupService.leaveGroup(viewer(A, 'member1'), group.slug),
    (err) => err.code === 'GROUP_OWNER_MUST_TRANSFER'
  );
  const transferred = await communityGroupService.transferOwnership(viewer(A, 'member1'), group.slug, B);
  assert.equal(transferred.group.owner, B);
  assert.equal(transferred.group.myRole, 'admin');
  const left = await communityGroupService.leaveGroup(viewer(A, 'member1'), group.slug);
  assert.equal(left.left, true);
});

test('sole owner leaving deletes group and its posts; HTTP routes work', async () => {
  const group = await makeGroup({ name: 'Solo Readers' });
  const { post } = await communityGroupService.createGroupPost(viewer(A, 'member1'), group.slug, {
    content: 'solo post',
  });
  const left = await communityGroupService.leaveGroup(viewer(A, 'member1'), group.slug);
  assert.equal(left.groupDeleted, true);
  assert.equal(left.postsDeleted, 1);
  assert.ok(store.posts.find((p) => String(p._id) === String(post._id)).deletedAt);
  await assert.rejects(
    () => communityGroupService.getGroup(viewer(A, 'member1'), group.slug),
    (err) => err.statusCode === 404
  );

  const createRes = await fetch(`${server.baseUrl}/api/v1/community-groups`, {
    method: 'POST',
    headers: { ...auth(A), 'content-type': 'application/json' },
    body: JSON.stringify({ name: 'HTTP Readers', privacy: 'public' }),
  });
  assert.equal(createRes.status, 201);
  const created = await createRes.json();
  assert.equal(created.group.slug, 'http-readers');
  assert.equal(created.group.myRole, 'owner');

  const listRes = await fetch(`${server.baseUrl}/api/v1/community-groups?scope=mine`, {
    headers: auth(A),
  });
  assert.equal(listRes.status, 200);
  const list = await listRes.json();
  assert.ok(list.items.some((g) => g.slug === 'http-readers'));

  const anonRes = await fetch(`${server.baseUrl}/api/v1/community-groups`);
  assert.equal(anonRes.status, 401);
});
