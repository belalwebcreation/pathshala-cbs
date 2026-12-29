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
const { Report } = await import('../src/models/Report.js');
const { PostMedia } = await import('../src/models/PostMedia.js');
const { adminService } = await import('../src/services/admin.service.js');
const { DiscussionCategory } = await import('../src/models/DiscussionCategory.js');
const { AuditLog } = await import('../src/models/AuditLog.js');
const { ModerationAction } = await import('../src/models/ModerationAction.js');
const {
  communityGroupService,
  flushGroupPostNotificationJobs,
} = await import('../src/services/communityGroup.service.js');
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
    reports: [],
    auditLogs: [],
    moderationActions: [],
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
      if ('$gt' in cond) {
        const vd = new Date(value); const cd = new Date(cond.$gt);
        return !Number.isNaN(vd.getTime()) && !Number.isNaN(cd.getTime()) && String(value).includes('-')
          ? vd > cd : String(value) > String(cond.$gt);
      }
      if ('$lt' in cond) {
        const vd = new Date(value); const cd = new Date(cond.$lt);
        return !Number.isNaN(vd.getTime()) && !Number.isNaN(cd.getTime()) && String(value).includes('-')
          ? vd < cd : String(value) < String(cond.$lt);
      }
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
patchCollection(Report, 'reports', { status: 'open', details: '' });
patchCollection(AuditLog, 'auditLogs');
patchCollection(ModerationAction, 'moderationActions');
PostMedia.find = () => new Query([]);
PostMedia.deleteMany = async () => ({ deletedCount: 0 });
// deletePost/updatePost call post.save(): attach one that writes back.
{
  const origFindOne = Post.findOne;
  Post.findOne = (filter) => {
    const q = origFindOne(filter);
    const origLean = q.lean.bind(q);
    q.lean = async () => {
      const row = await origLean();
      if (row) {
        row.save = async function save() {
          const stored = store.posts.find((x) => String(x._id) === String(row._id));
          if (stored) Object.assign(stored, JSON.parse(JSON.stringify(row)));
          return row;
        };
      }
      return row;
    };
    return q;
  };
}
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
function addMember(groupId, userId, role = 'member', status = 'active', notificationSetting = 'all') {
  store.members.push({
    _id: nextId(), group: groupId, user: userId, role, status,
    joinedAt: new Date().toISOString(), notificationSetting,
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

test('members list: status visibility, q search, pagination meta', async () => {
  const group = await makeGroup();
  addMember(group.id, B);
  addMember(group.id, D, 'member', 'pending');
  addMember(group.id, E, 'member', 'invited');
  addMember(group.id, C, 'member', 'banned');

  for (const [status, ids] of [
    ['active', [A, B]],
    ['pending', [D]],
    ['invited', [E]],
    ['banned', [C]],
  ]) {
    const list = await communityGroupService.listMembers(viewer(A, 'member1'), group.slug, { status });
    assert.deepEqual(list.items.map((m) => m.user.id).sort(), [...ids].sort(), status);
    assert.deepEqual(list.meta, { page: 1, limit: 50, total: ids.length, hasMore: false });
  }
  // Non-mod active member: active only.
  const active = await communityGroupService.listMembers(viewer(B, 'member2'), group.slug, {});
  assert.equal(active.total, 2);
  for (const status of ['pending', 'invited', 'banned']) {
    await assert.rejects(
      () => communityGroupService.listMembers(viewer(B, 'member2'), group.slug, { status }),
      (err) => err.statusCode === 403
    );
  }
  // Moderator may view the queues.
  store.members.find((m) => m.user === B).role = 'moderator';
  const queue = await communityGroupService.listMembers(viewer(B, 'member2'), group.slug, { status: 'pending' });
  assert.deepEqual(queue.items.map((m) => m.user.id), [D]);

  // q searches name/username, scoped to the status list.
  const byUsername = await communityGroupService.listMembers(viewer(A, 'member1'), group.slug, { q: 'member2' });
  assert.deepEqual(byUsername.items.map((m) => m.user.id), [B]);
  assert.equal(byUsername.meta.total, 1);
  const byName = await communityGroupService.listMembers(viewer(A, 'member1'), group.slug, { q: 'member 1' });
  assert.deepEqual(byName.items.map((m) => m.user.id), [A]);
  const noMatch = await communityGroupService.listMembers(viewer(A, 'member1'), group.slug, { q: 'zzzz' });
  assert.equal(noMatch.total, 0);

  // Pagination meta advances.
  const page1 = await communityGroupService.listMembers(viewer(A, 'member1'), group.slug, { page: 1, limit: 1 });
  assert.equal(page1.items.length, 1);
  assert.deepEqual(page1.meta, { page: 1, limit: 1, total: 2, hasMore: true });
  const page2 = await communityGroupService.listMembers(viewer(A, 'member1'), group.slug, { page: 2, limit: 1 });
  assert.equal(page2.items.length, 1);
  assert.equal(page2.meta.hasMore, false);
  assert.notEqual(page1.items[0].user.id, page2.items[0].user.id);
});

test('pending posts list + approve flow, pin fields, posts meta', async () => {
  const group = await makeGroup({ privacy: 'public', postApproval: true, name: 'Queue Readers' });
  addMember(group.id, B);
  const { post } = await communityGroupService.createGroupPost(viewer(B, 'member2'), group.slug, {
    content: 'queued post',
  });
  assert.equal(post.status, 'pending');
  assert.equal(post.isPinned, false);
  assert.equal(post.pinnedInGroup, false);

  const modQueue = await communityGroupService.listPosts(viewer(A, 'member1'), group.slug, { status: 'pending' });
  assert.deepEqual(modQueue.items.map((p) => String(p._id)), [String(post._id)]);
  assert.deepEqual(modQueue.meta, { page: 1, limit: 20, total: 1, hasMore: false });
  assert.equal(modQueue.nextCursor, null);
  assert.equal(modQueue.hasMore, false);
  const authorQueue = await communityGroupService.listPosts(viewer(B, 'member2'), group.slug, { status: 'pending' });
  assert.equal(authorQueue.total, 1, 'author sees own pending');
  const outsiderQueue = await communityGroupService.listPosts(viewer(C, 'member3'), group.slug, { status: 'pending' });
  assert.equal(outsiderQueue.total, 0, 'outsider sees no pending');

  const approved = await communityGroupService.approveGroupPost(viewer(A, 'member1'), group.slug, post._id);
  assert.equal(approved.post.status, 'published');
  assert.equal(approved.post.isPinned, approved.post.pinnedInGroup);

  const published = await communityGroupService.listPosts(viewer(C, 'member3'), group.slug, { status: 'published' });
  assert.equal(published.total, 1);
  assert.equal(published.items[0].isPinned, false);
  assert.equal(published.items[0].pinnedInGroup, false);

  const pinned = await communityGroupService.pinGroupPost(viewer(A, 'member1'), group.slug, post._id, true);
  assert.equal(pinned.isPinned, true);
  assert.equal(pinned.pinnedInGroup, true);
  assert.equal(String(pinned.post._id), String(post._id));
  assert.equal(pinned.post.isPinned, true);
  assert.equal(pinned.post.pinnedInGroup, true);
  const afterPin = await communityGroupService.listPosts(viewer(C, 'member3'), group.slug, {});
  assert.equal(afterPin.items[0].isPinned, true);
  assert.equal(afterPin.items[0].pinnedInGroup, true);
});

test('invited->active forbidden for admin; accept-invite and join accept', async () => {
  const group = await makeGroup();
  await communityGroupService.inviteMembers(viewer(A, 'member1'), group.slug, [E]);
  await assert.rejects(
    () => communityGroupService.updateMember(viewer(A, 'member1'), group.slug, E, { status: 'active' }),
    (err) => err.statusCode === 403 && err.code === 'INVITE_ACCEPT_REQUIRED'
  );
  assert.equal(store.members.find((m) => m.user === E).status, 'invited');

  const accepted = await communityGroupService.acceptInvite(viewer(E, 'member5'), group.slug);
  assert.equal(accepted.status, 'active');
  assert.equal(accepted.accepted, true);
  assert.equal(store.members.find((m) => m.user === E).status, 'active');
  assert.equal(store.groups[0].memberCount, 2);

  await assert.rejects(
    () => communityGroupService.acceptInvite(viewer(C, 'member3'), group.slug),
    (err) => err.statusCode === 404 && err.code === 'GROUP_INVITE_NOT_FOUND'
  );

  // join on invited also accepts; PATCH own status active too.
  const group2 = await makeGroup({ name: 'Second Readers' });
  await communityGroupService.inviteMembers(viewer(A, 'member1'), group2.slug, [D]);
  const joined = await communityGroupService.joinGroup(viewer(D, 'member4'), group2.slug);
  assert.equal(joined.status, 'active');

  const group3 = await makeGroup({ name: 'Third Readers' });
  await communityGroupService.inviteMembers(viewer(A, 'member1'), group3.slug, [C]);
  const patched = await communityGroupService.updateMember(viewer(C, 'member3'), group3.slug, C, { status: 'active' });
  assert.equal(patched.member.status, 'active');
  assert.equal(store.members.find((m) => String(m.group) === group3.id && m.user === C).status, 'active');

  // HTTP accept-invite route.
  const group4 = await makeGroup({ name: 'Fourth Readers' });
  await communityGroupService.inviteMembers(viewer(A, 'member1'), group4.slug, [B]);
  const res = await fetch(`${server.baseUrl}/api/v1/community-groups/${group4.slug}/accept-invite`, {
    method: 'POST',
    headers: auth(B),
  });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'active');
});

test('unban removes membership; user must rejoin/request', async () => {
  const group = await makeGroup();
  addMember(group.id, B);
  await communityGroupService.updateMember(viewer(A, 'member1'), group.slug, B, { status: 'banned' });
  const unbanned = await communityGroupService.updateMember(viewer(A, 'member1'), group.slug, B, { status: 'active' });
  assert.equal(unbanned.unbanned, true);
  assert.deepEqual(unbanned.member, { userId: B, status: 'removed' });
  assert.ok(!store.members.some((m) => String(m.group) === group.id && m.user === B), 'row deleted');

  // Private group: rejoin is a fresh pending request, then approval.
  const rejoined = await communityGroupService.joinGroup(viewer(B, 'member2'), group.slug);
  assert.equal(rejoined.status, 'pending');
  const approved = await communityGroupService.updateMember(viewer(A, 'member1'), group.slug, B, { status: 'active' });
  assert.equal(approved.member.status, 'active');
});

test('group moderator deletes post/comment; banned/pending cannot act on old posts', async () => {
  const group = await makeGroup({ privacy: 'public', name: 'Mod Readers' });
  addMember(group.id, B);
  addMember(group.id, E, 'moderator');
  const { post } = await communityGroupService.createGroupPost(viewer(B, 'member2'), group.slug, {
    content: 'mod target post',
  });
  const comment = await commentService.createComment(post._id, viewer(B, 'member2'), 'mod target comment');
  const commentId = comment._id || comment.id;
  const deletedComment = await commentService.deleteComment(commentId, viewer(E, 'member5'));
  assert.equal(deletedComment.deleted, true);
  const deletedPost = await postService.deletePost(post._id, viewer(E, 'member5'));
  assert.equal(deletedPost.deleted, true);
  assert.ok(store.posts.find((p) => String(p._id) === String(post._id)).deletedAt);

  // Banned author loses edit/react/comment on old group posts, but
  // may still delete their OWN post (checked after the blocks).
  const { post: ownPost } = await communityGroupService.createGroupPost(viewer(B, 'member2'), group.slug, {
    content: 'before ban post',
  });
  const { post: ownerPost } = await communityGroupService.createGroupPost(viewer(A, 'member1'), group.slug, {
    content: 'owner post',
  });
  await communityGroupService.updateMember(viewer(A, 'member1'), group.slug, B, { status: 'banned' });
  await assert.rejects(
    () => postService.updatePost(ownPost._id, viewer(B, 'member2'), { content: 'edited' }),
    (err) => err.statusCode === 403 && err.code === 'GROUP_BANNED'
  );
  const ownDeleted = await postService.deletePost(ownPost._id, viewer(B, 'member2'));
  assert.equal(ownDeleted.deleted, true, 'banned author can delete own group post');
  await assert.rejects(
    () => commentService.createComment(ownerPost._id, viewer(B, 'member2'), 'hi'),
    (err) => [403, 404].includes(err.statusCode)
  );
  await assert.rejects(
    () => postService.toggleReaction(ownerPost._id, viewer(B, 'member2'), 'like'),
    (err) => [403, 404].includes(err.statusCode)
  );

  // Pending member of a public group cannot comment/react/edit either.
  addMember(group.id, D);
  const { post: pendingAuthorPost } = await communityGroupService.createGroupPost(viewer(D, 'member4'), group.slug, {
    content: 'pending author post',
  });
  store.members.find((m) => String(m.group) === group.id && m.user === D).status = 'pending';
  await assert.rejects(
    () => commentService.createComment(ownerPost._id, viewer(D, 'member4'), 'hi'),
    (err) => err.statusCode === 403 && err.code === 'GROUP_MEMBERSHIP_REQUIRED'
  );
  await assert.rejects(
    () => postService.toggleReaction(ownerPost._id, viewer(D, 'member4'), 'like'),
    (err) => err.statusCode === 403 && err.code === 'GROUP_MEMBERSHIP_REQUIRED'
  );
  await assert.rejects(
    () => postService.updatePost(pendingAuthorPost._id, viewer(D, 'member4'), { content: 'edited' }),
    (err) => err.statusCode === 403 && err.code === 'GROUP_MEMBERSHIP_REQUIRED'
  );
  // Removed author (no row) also cannot edit their old group post.
  store.members = store.members.filter((m) => !(String(m.group) === group.id && m.user === D));
  await assert.rejects(
    () => postService.updatePost(pendingAuthorPost._id, viewer(D, 'member4'), { content: 'edited' }),
    (err) => err.statusCode === 403 && err.code === 'GROUP_MEMBERSHIP_REQUIRED'
  );
});

test('report group/post, duplicate 409, admin listing sees them', async () => {
  const group = await makeGroup({ privacy: 'public', name: 'Report Readers' });
  addMember(group.id, B);
  const { post } = await communityGroupService.createGroupPost(viewer(B, 'member2'), group.slug, {
    content: 'reportable post',
  });

  const groupReport = await communityGroupService.reportGroup(viewer(C, 'member3'), group.slug, {
    reason: 'spam', details: 'bad group',
  });
  assert.equal(groupReport.report.targetType, 'community_group');
  assert.equal(String(groupReport.report.targetId), group.id);
  assert.equal(groupReport.report.status, 'open');
  await assert.rejects(
    () => communityGroupService.reportGroup(viewer(C, 'member3'), group.slug, { reason: 'other' }),
    (err) => err.statusCode === 409 && err.code === 'DUPLICATE_REPORT'
  );

  const postReport = await communityGroupService.reportGroupPost(viewer(C, 'member3'), group.slug, post._id, {
    reason: 'harassment',
  });
  assert.equal(postReport.report.targetType, 'post');
  assert.equal(String(postReport.report.targetId), String(post._id));
  await assert.rejects(
    () => communityGroupService.reportGroupPost(viewer(C, 'member3'), group.slug, post._id, { reason: 'spam' }),
    (err) => err.statusCode === 409 && err.code === 'DUPLICATE_REPORT'
  );
  // A different reporter may still report.
  await communityGroupService.reportGroupPost(viewer(D, 'member4'), group.slug, post._id, { reason: 'spam' });

  // Private group: outsider cannot report what they cannot see.
  const privateGroup = await makeGroup({ name: 'Hidden Readers' });
  await assert.rejects(
    () => communityGroupService.reportGroup(viewer(C, 'member3'), privateGroup.slug, { reason: 'spam' }),
    (err) => err.statusCode === 403 && err.code === 'GROUP_PRIVATE'
  );

  // Admin report listing includes the new target type and filters by it.
  const all = await adminService.listReports({ page: 1, limit: 20 });
  assert.equal(all.total, 3);
  const filtered = await adminService.listReports({ page: 1, limit: 20, targetType: 'community_group' });
  assert.equal(filtered.total, 1);
  assert.equal(filtered.items[0].targetType, 'community_group');

  // HTTP routes.
  const res = await fetch(`${server.baseUrl}/api/v1/community-groups/${group.slug}/report`, {
    method: 'POST',
    headers: { ...auth(E), 'content-type': 'application/json' },
    body: JSON.stringify({ reason: 'other', details: 'via http' }),
  });
  assert.equal(res.status, 201);
  assert.equal((await res.json()).report.targetType, 'community_group');
  const postRes = await fetch(
    `${server.baseUrl}/api/v1/community-groups/${group.slug}/posts/${post._id}/report`,
    {
      method: 'POST',
      headers: { ...auth(E), 'content-type': 'application/json' },
      body: JSON.stringify({ reason: 'spam' }),
    }
  );
  assert.equal(postRes.status, 201);
  const badReason = await fetch(`${server.baseUrl}/api/v1/community-groups/${group.slug}/report`, {
    method: 'POST',
    headers: { ...auth(D), 'content-type': 'application/json' },
    body: JSON.stringify({ reason: 'nope' }),
  });
  assert.equal(badReason.status, 400);
});

test('new group post notifications respect notificationSetting (all/highlights/off)', async () => {
  const group = await makeGroup({ privacy: 'public', name: 'Notify Readers' });
  addMember(group.id, B, 'member', 'active', 'all');
  addMember(group.id, C, 'member', 'active', 'highlights');
  addMember(group.id, D, 'member', 'active', 'off');
  addMember(group.id, E, 'member', 'active', 'all');
  const notesFor = (postId) => store.notifications
    .filter((n) => n.type === 'community_group_post' && n.link === `/posts/${postId}`)
    .map((n) => String(n.recipientId))
    .sort();

  // Regular member posts: 'all' members only (owner A + E), not
  // highlights (C), not off (D), not the author (B).
  const { post } = await communityGroupService.createGroupPost(viewer(B, 'member2'), group.slug, {
    content: 'member announcement',
  });
  await flushGroupPostNotificationJobs();
  assert.deepEqual(notesFor(post._id), [A, E].sort());
  const keys = store.notifications
    .filter((n) => n.type === 'community_group_post')
    .map((n) => n.dedupeKey);
  assert.equal(new Set(keys).size, keys.length, 'idempotency key per post+user');

  // Owner posts: highlights members are notified too; off never.
  const { post: ownerPost } = await communityGroupService.createGroupPost(viewer(A, 'member1'), group.slug, {
    content: 'owner announcement',
  });
  await flushGroupPostNotificationJobs();
  assert.deepEqual(notesFor(ownerPost._id), [B, C, E].sort());

  // Approval flow: no fan-out while pending, fan-out on approve.
  const approvalGroup = await makeGroup({ privacy: 'public', postApproval: true, name: 'Notify Queue' });
  addMember(approvalGroup.id, B, 'member', 'active', 'all');
  addMember(approvalGroup.id, E, 'member', 'active', 'all');
  const { post: pendingPost } = await communityGroupService.createGroupPost(viewer(B, 'member2'), approvalGroup.slug, {
    content: 'pending announcement',
  });
  assert.deepEqual(notesFor(pendingPost._id), []);
  await communityGroupService.approveGroupPost(viewer(A, 'member1'), approvalGroup.slug, pendingPost._id);
  await flushGroupPostNotificationJobs();
  assert.deepEqual(notesFor(pendingPost._id), [A, E].sort());
});

test('member notificationSetting: self only', async () => {
  const group = await makeGroup({ privacy: 'public', name: 'Settings Readers' });
  addMember(group.id, B);
  const own = await communityGroupService.updateMember(viewer(B, 'member2'), group.slug, B, {
    notificationSetting: 'off',
  });
  assert.equal(own.member.notificationSetting, 'off');
  assert.equal(store.members.find((m) => m.user === B).notificationSetting, 'off');

  await assert.rejects(
    () => communityGroupService.updateMember(viewer(B, 'member2'), group.slug, A, { notificationSetting: 'off' }),
    (err) => err.statusCode === 403
  );
  await assert.rejects(
    () => communityGroupService.updateMember(viewer(A, 'member1'), group.slug, B, { notificationSetting: 'all' }),
    (err) => err.statusCode === 403 && err.code === 'GROUP_NOTIFICATION_SETTING_OWN_ONLY'
  );
  assert.equal(store.members.find((m) => m.user === B).notificationSetting, 'off');
});

test('public group: outsider may read but not react/comment until joining', async () => {
  const group = await makeGroup({ privacy: 'public', name: 'Interact Readers' });
  addMember(group.id, B);
  const { post } = await communityGroupService.createGroupPost(viewer(B, 'member2'), group.slug, {
    content: 'public interact post',
  });
  const detail = await postService.getPostById(post._id, viewer(C, 'member3'));
  assert.equal(String(detail._id), String(post._id));
  await assert.rejects(
    () => commentService.createComment(post._id, viewer(C, 'member3'), 'hi'),
    (err) => err.statusCode === 403 && err.code === 'GROUP_MEMBERSHIP_REQUIRED'
  );
  await assert.rejects(
    () => postService.toggleReaction(post._id, viewer(C, 'member3'), 'like'),
    (err) => err.statusCode === 403 && err.code === 'GROUP_MEMBERSHIP_REQUIRED'
  );
  await communityGroupService.joinGroup(viewer(C, 'member3'), group.slug);
  const comment = await commentService.createComment(post._id, viewer(C, 'member3'), 'joined now');
  assert.ok(comment._id || comment.id);
});
