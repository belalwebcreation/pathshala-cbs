import assert from 'node:assert/strict';
import test, { beforeEach } from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv();

/**
 * Group moderation hierarchy + own-content delete + background
 * notification fan-out + viewer payload flags. No-DB: models
 * monkey-patched with an in-memory matcher (same pattern as
 * community-groups.test.js).
 */
const A = '507f1f77bcf86cd799439011'; // group owner
const B = '507f1f77bcf86cd799439012'; // member / author
const C = '507f1f77bcf86cd799439013'; // group moderator
const D = '507f1f77bcf86cd799439014'; // group admin
const E = '507f1f77bcf86cd799439015'; // outsider (non-member)
const F = '507f1f77bcf86cd799439016'; // second member
const S = '507f1f77bcf86cd799439017'; // site super_admin
const G = '507f1f77bcf86cd799439020'; // group id
const viewer = (id, role = 'member') => ({ id, role, username: `user${id.slice(-2)}` });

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
const { PostMedia } = await import('../src/models/PostMedia.js');
const { AuditLog } = await import('../src/models/AuditLog.js');
const { ModerationAction } = await import('../src/models/ModerationAction.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { ConversationParticipant } = await import('../src/models/ConversationParticipant.js');
const { postService } = await import('../src/services/post.service.js');
const { commentService } = await import('../src/services/comment.service.js');
const {
  communityGroupService,
  flushGroupPostNotificationJobs,
  notifyNewGroupPost,
} = await import('../src/services/communityGroup.service.js');
const { messagingService, conversationViewerFields } = await import(
  '../src/services/messaging.service.js'
);

let store;
let seq;
const nextId = () =>
  `507f1f77bcf86cd79944${String(2000 + ++seq).padStart(4, '0')}`.slice(0, 24);

function resetStore() {
  seq = 0;
  store = {
    users: [A, B, C, D, E, F, S].map((id, i) => ({
      _id: id,
      fullName: `Member ${i + 1}`,
      username: `member${i + 1}`,
      avatarUrl: '',
      role: id === S ? 'super_admin' : 'member',
      status: 'active',
      deletedAt: null,
      privacy: { allowMessages: true },
      stats: { postsCount: 0, commentsCount: 0, reactionsReceived: 0 },
    })),
    blocks: [],
    follows: [],
    groups: [{
      _id: G, name: 'Open Readers', slug: 'open-readers', privacy: 'public',
      owner: A, createdBy: A, memberCount: 5, postApproval: false, deletedAt: null,
    }],
    members: [
      { _id: nextId(), group: G, user: A, role: 'owner', status: 'active', notificationSetting: 'all', joinedAt: new Date().toISOString() },
      { _id: nextId(), group: G, user: B, role: 'member', status: 'active', notificationSetting: 'all', joinedAt: new Date().toISOString() },
      { _id: nextId(), group: G, user: C, role: 'moderator', status: 'active', notificationSetting: 'all', joinedAt: new Date().toISOString() },
      { _id: nextId(), group: G, user: D, role: 'admin', status: 'active', notificationSetting: 'all', joinedAt: new Date().toISOString() },
      { _id: nextId(), group: G, user: F, role: 'member', status: 'active', notificationSetting: 'all', joinedAt: new Date().toISOString() },
    ],
    posts: [],
    comments: [],
    notifications: [],
    bookmarks: [],
    reactions: [],
    auditLogs: [],
    moderationActions: [],
    conversations: [],
    participants: [],
  };
}

function matches(doc, query) {
  return Object.entries(query || {}).every(([key, cond]) => {
    if (key === '$or') return cond.some((sub) => matches(doc, sub));
    if (key === '$and') return cond.every((sub) => matches(doc, sub));
    const value = doc[key];
    if (cond && typeof cond === 'object' && !(cond instanceof RegExp) && !(cond instanceof Date)) {
      if ('$in' in cond) return cond.$in.map(String).includes(String(value));
      if ('$nin' in cond) return !cond.$nin.map(String).includes(String(value));
      if ('$ne' in cond) return String(value) !== String(cond.$ne);
      if ('$gt' in cond) return String(value) > String(cond.$gt);
      if ('$gte' in cond) return value >= cond.$gte;
      if ('$lt' in cond) return String(value) < String(cond.$lt);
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
        if (path === 'authorId' || path === 'user' || path === 'userId') {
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
}

patchCollection(User, 'users');
patchCollection(UserBlock, 'blocks');
patchCollection(Follow, 'follows');
patchCollection(CommunityGroup, 'groups');
patchCollection(CommunityGroupMember, 'members');
patchCollection(Post, 'posts', {
  mediaIds: [], pinnedInGroup: false, isPinned: false, deletedAt: null,
  reactionCounts: {}, totalReactions: 0, commentCount: 0, visibility: 'public',
  status: 'published', category: 'general', postType: 'general',
});
patchCollection(Comment, 'comments', { deletedAt: null, mentions: [], reactionCount: 0, replyCount: 0, depth: 0, parentCommentId: null });
patchCollection(Notification, 'notifications');
patchCollection(Bookmark, 'bookmarks');
patchCollection(Reaction, 'reactions');
patchCollection(AuditLog, 'auditLogs');
patchCollection(ModerationAction, 'moderationActions');
patchCollection(Conversation, 'conversations');
patchCollection(ConversationParticipant, 'participants');
PostMedia.find = () => new Query([]);
PostMedia.deleteMany = async () => ({ deletedCount: 0 });
CommentReaction.find = () => new Query([]);
CommentReaction.countDocuments = async () => 0;
CommunitySettings.findOne = () => new Query([], { single: true });
NotificationPreference.findOne = () => new Query([], { single: true });
Notification.findOneAndUpdate = () => new Query([], { single: true });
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

beforeEach(async () => {
  await flushGroupPostNotificationJobs();
  resetStore();
});

function seedPost(authorId, content = 'group post') {
  const post = {
    _id: nextId(), authorId, content, groupId: G, groupPrivacy: 'public',
    visibility: 'public', status: 'published', category: 'general',
    postType: 'general', mediaIds: [], deletedAt: null, isPinned: false,
    pinnedInGroup: false, reactionCounts: {}, totalReactions: 0,
    commentCount: 0, createdAt: new Date().toISOString(),
  };
  store.posts.push(post);
  return post;
}
function seedComment(postId, authorId, content = 'group comment') {
  const comment = {
    _id: nextId(), postId, authorId, content, parentCommentId: null,
    depth: 0, mentions: [], reactionCount: 0, replyCount: 0,
    deletedAt: null, createdAt: new Date().toISOString(),
  };
  store.comments.push(comment);
  return comment;
}
const membershipOf = (userId) => store.members.find((m) => m.user === userId);

test('banned/removed author deletes own group post+comment, edit stays blocked, outsider cannot delete', async () => {
  const post = seedPost(B);
  const ownerPost = seedPost(A, 'owner post');
  const comment = seedComment(ownerPost._id, B);
  const ownComment = seedComment(post._id, B, 'on own post');

  // Ban B (role resets to member, as updateMember does).
  membershipOf(B).status = 'banned';
  membershipOf(B).role = 'member';

  await assert.rejects(
    () => postService.updatePost(post._id, viewer(B), { content: 'edited' }),
    (err) => err.statusCode === 403 && err.code === 'GROUP_BANNED'
  );
  await assert.rejects(
    () => commentService.updateComment(comment._id, viewer(B), 'edited'),
    (err) => err.statusCode === 403 && err.code === 'GROUP_BANNED'
  );
  // Non-author non-member still cannot delete either.
  await assert.rejects(
    () => postService.deletePost(post._id, viewer(E)),
    (err) => err.statusCode === 403
  );
  await assert.rejects(
    () => commentService.deleteComment(comment._id, viewer(E)),
    (err) => err.statusCode === 403
  );

  const deletedComment = await commentService.deleteComment(comment._id, viewer(B));
  assert.equal(deletedComment.deleted, true, 'banned author deletes own comment');
  const deletedPost = await postService.deletePost(post._id, viewer(B));
  assert.equal(deletedPost.deleted, true, 'banned author deletes own post');
  assert.ok(store.posts.find((p) => p._id === post._id).deletedAt);
  // Own-content delete is not moderation: no audit rows.
  assert.equal(store.auditLogs.length, 0);
  assert.equal(store.moderationActions.length, 0);

  // Removed author (membership row gone) can also delete own comment.
  store.members = store.members.filter((m) => m.user !== B);
  const removed = await commentService.deleteComment(ownComment._id, viewer(B));
  assert.equal(removed.deleted, true, 'removed author deletes own comment');
});

test('moderation hierarchy: moderator/admin cannot delete owner content, owner can delete moderator content, deletes audited', async () => {
  const ownerPost = seedPost(A, 'owner post');
  const ownerComment = seedComment(ownerPost._id, A, 'owner comment');
  const modPost = seedPost(C, 'moderator post');
  const memberPost = seedPost(B, 'member post');
  const memberComment = seedComment(ownerPost._id, B, 'member comment');
  const adminPost = seedPost(D, 'admin post');

  await assert.rejects(
    () => postService.deletePost(ownerPost._id, viewer(C)),
    (err) => err.statusCode === 403 && err.code === 'GROUP_ROLE_HIERARCHY',
    'moderator cannot delete owner post'
  );
  await assert.rejects(
    () => postService.deletePost(ownerPost._id, viewer(D)),
    (err) => err.statusCode === 403 && err.code === 'GROUP_ROLE_HIERARCHY',
    'admin cannot delete owner post'
  );
  await assert.rejects(
    () => commentService.deleteComment(ownerComment._id, viewer(C)),
    (err) => err.statusCode === 403 && err.code === 'GROUP_ROLE_HIERARCHY',
    'moderator cannot delete owner comment'
  );
  await assert.rejects(
    () => commentService.deleteComment(ownerComment._id, viewer(D)),
    (err) => err.statusCode === 403 && err.code === 'GROUP_ROLE_HIERARCHY',
    'admin cannot delete owner comment'
  );
  await assert.rejects(
    () => postService.deletePost(adminPost._id, viewer(C)),
    (err) => err.code === 'GROUP_ROLE_HIERARCHY',
    'moderator cannot delete admin post'
  );
  // Plain member cannot delete another member's post.
  await assert.rejects(
    () => postService.deletePost(memberPost._id, viewer(F)),
    (err) => err.statusCode === 403
  );
  assert.equal(store.auditLogs.length, 0, 'blocked deletes are not audited as done');

  // Moderator deletes member comment; admin deletes moderator post;
  // owner deletes admin post. Each is audit + moderation logged.
  await commentService.deleteComment(memberComment._id, viewer(C));
  await postService.deletePost(modPost._id, viewer(D));
  await postService.deletePost(adminPost._id, viewer(A));

  assert.equal(store.auditLogs.length, 3);
  assert.equal(store.moderationActions.length, 3);
  const [commentLog, modPostLog, adminPostLog] = store.auditLogs;
  assert.equal(commentLog.action, 'community_group_comment_deleted');
  assert.equal(String(commentLog.actorId), C);
  assert.equal(commentLog.actorRole, 'group:moderator');
  assert.equal(String(commentLog.targetId), String(memberComment._id));
  assert.equal(commentLog.metadata.groupId, G);
  assert.equal(commentLog.metadata.groupSlug, 'open-readers');
  assert.equal(String(commentLog.metadata.targetAuthorId), B);
  assert.equal(modPostLog.action, 'community_group_post_deleted');
  assert.equal(modPostLog.actorRole, 'group:admin');
  assert.equal(modPostLog.metadata.actorGroupRole, 'admin');
  assert.equal(modPostLog.metadata.targetAuthorGroupRole, 'moderator');
  assert.equal(adminPostLog.actorRole, 'group:owner');
  assert.deepEqual(
    store.moderationActions.map((m) => m.action),
    ['comment_removed', 'post_removed', 'post_removed']
  );
  assert.ok(store.moderationActions.every((m) => m.metadata.groupId === G));

  // Site super_admin override still deletes the owner's post, logged.
  await postService.deletePost(ownerPost._id, viewer(S, 'super_admin'));
  const siteLog = store.auditLogs.at(-1);
  assert.equal(siteLog.actorRole, 'super_admin');
  assert.equal(siteLog.metadata.via, 'site_moderator');
  assert.equal(siteLog.metadata.groupId, G);
});

test('notification fan-out: background, all members past 500, settings respected, idempotent', async () => {
  // 505 extra members; member ids sort ascending, so the newest
  // joiner is last — the old oldest-500 cap would have skipped them.
  const bulk = [];
  for (let i = 1; i <= 505; i += 1) {
    const userId = `607f1f77bcf86cd79944${String(i).padStart(4, '0')}`;
    store.users.push({
      _id: userId, fullName: `Bulk ${i}`, username: `bulk${i}`, avatarUrl: '',
      role: 'member', status: 'active', deletedAt: null,
      privacy: {}, stats: { postsCount: 0, commentsCount: 0 },
    });
    const member = {
      _id: `707f1f77bcf86cd79944${String(i).padStart(4, '0')}`,
      group: G, user: userId, role: 'member', status: 'active',
      notificationSetting: i === 2 ? 'off' : i === 3 ? 'highlights' : 'all',
      joinedAt: new Date().toISOString(),
    };
    store.members.push(member);
    bulk.push(member);
  }
  const newest = bulk.at(-1).user;

  // Regular member B posts: response returns before fan-out runs.
  const { post } = await communityGroupService.createGroupPost(viewer(B), 'open-readers', {
    content: 'big group announcement',
  });
  const notesFor = (postId) =>
    store.notifications.filter(
      (n) => n.type === 'community_group_post' && n.link === `/posts/${postId}`
    );
  assert.equal(notesFor(post._id).length, 0, 'fan-out does not block the response');

  await flushGroupPostNotificationJobs();
  const recipients = new Set(notesFor(post._id).map((n) => String(n.recipientId)));
  // Eligible: owner/moderator/admin/member F (4, author B excluded)
  // + 503 of 505 bulk ('off' and 'highlights' excluded for a
  // regular-member author).
  assert.equal(recipients.size, 507);
  assert.ok(recipients.has(newest), 'newest (>500th) member notified');
  assert.ok(!recipients.has(bulk[1].user), "'off' member not notified");
  assert.ok(!recipients.has(bulk[2].user), "'highlights' member not notified for member author");
  assert.ok(!recipients.has(B), 'author not notified');

  // Idempotent re-run: same recipients processed, no duplicates.
  const group = store.groups[0];
  const processed = await notifyNewGroupPost(group, store.posts.find((p) => String(p._id) === String(post._id)), {
    id: B, role: 'member', username: 'member2',
  });
  assert.equal(processed, 507);
  assert.equal(notesFor(post._id).length, 507, 'no duplicate notifications');

  // Owner posts: 'highlights' members are included, 'off' still not.
  const ownerPost = seedPost(A, 'owner announcement');
  const ownerProcessed = await notifyNewGroupPost(group, ownerPost, {
    id: A, role: 'owner', username: 'member1',
  });
  const ownerRecipients = new Set(notesFor(ownerPost._id).map((n) => String(n.recipientId)));
  assert.equal(ownerProcessed, 508); // 507 - owner + author B + highlights member
  assert.ok(ownerRecipients.has(bulk[2].user), "'highlights' member notified for owner author");
  assert.ok(!ownerRecipients.has(bulk[1].user), "'off' member never notified");
  assert.ok(ownerRecipients.has(newest));
});

test('post/comment payload flags: group summary, membership, canDelete/canModerate', async () => {
  const ownerPost = seedPost(A, 'owner post');
  const memberPost = seedPost(B, 'member post');
  const ownerComment = seedComment(ownerPost._id, A, 'owner comment');
  const memberComment = seedComment(ownerPost._id, B, 'member comment');

  const feedAs = async (v) => {
    const { items } = await postService.listFeed({ viewer: v, feed: 'all', limit: 20 });
    return new Map(items.map((p) => [String(p._id), p]));
  };

  // Outsider sees the public-group post with Join-button context.
  const outsider = await feedAs(viewer(E));
  const seen = outsider.get(String(ownerPost._id));
  assert.deepEqual(seen.group, { id: G, slug: 'open-readers', name: 'Open Readers', privacy: 'public' });
  assert.equal(seen.viewerIsGroupMember, false);
  assert.equal(seen.viewerGroupRole, null);
  assert.equal(seen.viewerGroupStatus, null);
  assert.equal(seen.canDelete, false);
  assert.equal(seen.canModerate, false);

  // Anonymous: same group context, no membership.
  const anon = await feedAs(null);
  assert.equal(anon.get(String(ownerPost._id)).group.slug, 'open-readers');
  assert.equal(anon.get(String(ownerPost._id)).viewerIsGroupMember, false);
  assert.equal(anon.get(String(ownerPost._id)).canDelete, false);

  // Moderator: canModerate, but cannot delete owner's post; can
  // delete member's post.
  const mod = await feedAs(viewer(C));
  assert.equal(mod.get(String(ownerPost._id)).viewerGroupRole, 'moderator');
  assert.equal(mod.get(String(ownerPost._id)).viewerGroupStatus, 'active');
  assert.equal(mod.get(String(ownerPost._id)).viewerIsGroupMember, true);
  assert.equal(mod.get(String(ownerPost._id)).canModerate, true);
  assert.equal(mod.get(String(ownerPost._id)).canDelete, false);
  assert.equal(mod.get(String(memberPost._id)).canDelete, true);

  // Admin cannot delete owner's post either; owner can delete own.
  const admin = await feedAs(viewer(D));
  assert.equal(admin.get(String(ownerPost._id)).canDelete, false);
  assert.equal(admin.get(String(memberPost._id)).canDelete, true);
  const owner = await feedAs(viewer(A));
  assert.equal(owner.get(String(ownerPost._id)).canDelete, true);
  assert.equal(owner.get(String(memberPost._id)).canDelete, true);

  // Detail payload carries the same flags.
  const detail = await postService.getPostById(ownerPost._id, viewer(E));
  assert.equal(detail.group.slug, 'open-readers');
  assert.equal(detail.viewerIsGroupMember, false);

  // Comment flags mirror the hierarchy.
  const { items } = await commentService.listByPost(ownerPost._id, { viewer: viewer(C) });
  const byId = new Map(items.map((c) => [String(c._id), c]));
  assert.equal(byId.get(String(ownerComment._id)).canDelete, false);
  assert.equal(byId.get(String(ownerComment._id)).canModerate, true);
  assert.equal(byId.get(String(ownerComment._id)).viewerGroupRole, 'moderator');
  assert.equal(byId.get(String(memberComment._id)).canDelete, true);
});

test('conversation payload: viewerRole/myRole/canSend with onlyAdminsCanSend', async () => {
  const convId = nextId();
  store.conversations.push({
    _id: convId, type: 'group', name: 'Study', onlyAdminsCanSend: true,
    inviteEnabled: true, createdBy: A,
  });
  store.participants.push(
    { _id: nextId(), conversationId: convId, userId: A, role: 'admin', leftAt: null },
    { _id: nextId(), conversationId: convId, userId: B, role: 'member', leftAt: null }
  );

  const asMember = await messagingService.getConversationDetail(convId, B);
  assert.equal(asMember.viewerRole, 'member');
  assert.equal(asMember.myRole, 'member');
  assert.equal(asMember.canSend, false, 'member cannot send when onlyAdminsCanSend');
  assert.equal(asMember.conversation.viewerRole, 'member');
  assert.equal(asMember.conversation.canSend, false);
  assert.equal(asMember.conversation.onlyAdminsCanSend, true);

  const asAdmin = await messagingService.getConversationDetail(convId, A);
  assert.equal(asAdmin.viewerRole, 'admin');
  assert.equal(asAdmin.canSend, true);

  const updated = await messagingService.updateGroup(convId, A, { onlyAdminsCanSend: false });
  assert.equal(updated.viewerRole, 'admin');
  assert.equal(updated.canSend, true);
  assert.deepEqual(
    conversationViewerFields({ type: 'group', onlyAdminsCanSend: false }, 'member'),
    { viewerRole: 'member', myRole: 'member', canSend: true }
  );
  assert.deepEqual(
    conversationViewerFields({ type: 'private', onlyAdminsCanSend: true }, 'member'),
    { viewerRole: 'member', myRole: 'member', canSend: true }
  );
});
