import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv();

const VIEWER = '507f1f77bcf86cd799439011';
const AUTHOR = '507f1f77bcf86cd799439012';
const OTHER = '507f1f77bcf86cd799439013';
const POST_ID = '507f1f77bcf86cd799439014';
const MEDIA_ID = '507f1f77bcf86cd799439015';
const viewer = { id: VIEWER, role: 'member', username: 'viewer' };

/** Chainable mongoose-query stub resolving to `result`. */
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

test('cursor encode/decode round-trip and keyset condition shape', async () => {
  const { encodeCursor, decodeCursor, keysetCondition } = await import('../src/utils/cursor.js');
  const cursor = encodeCursor([true, '2026-12-28T00:00:00.000Z', POST_ID]);
  assert.deepEqual(decodeCursor(cursor, 3), [true, '2026-12-28T00:00:00.000Z', POST_ID]);
  assert.throws(() => decodeCursor('not-a-cursor!!', 3), (e) => e.code === 'INVALID_CURSOR');
  assert.throws(() => decodeCursor(encodeCursor([1]), 3), (e) => e.code === 'INVALID_CURSOR');

  const cond = keysetCondition(['isPinned', 'createdAt', '_id'], [true, new Date(0), POST_ID]);
  assert.equal(cond.$or.length, 3);
  assert.deepEqual(cond.$or[0], { isPinned: { $lt: true } });
  assert.equal(cond.$or[1].isPinned, true);
  assert.ok(cond.$or[1].createdAt.$lt instanceof Date);
  assert.equal(cond.$or[2]._id.$lt, POST_ID);
});

test('feed/reactions query schemas validate and default', async () => {
  const { feedQuerySchema, reactionsQuerySchema } = await import('../src/validators/social.validator.js');
  const parsed = feedQuerySchema.parse({});
  assert.equal(parsed.feed, 'all');
  assert.equal(parsed.limit, 12);
  assert.equal(feedQuerySchema.parse({ feed: 'drafts', authorId: AUTHOR }).feed, 'drafts');
  assert.throws(() => feedQuerySchema.parse({ feed: 'bogus' }));
  assert.throws(() => feedQuerySchema.parse({ authorId: 'nope' }));
  assert.throws(() => feedQuerySchema.parse({ limit: 500 }));
  assert.equal(reactionsQuerySchema.parse({ type: 'love' }).type, 'love');
  assert.throws(() => reactionsQuerySchema.parse({ type: 'bogus' }));
});

test('visibilityCondition: anonymous public-only, member gets members+own+followed', async () => {
  const { visibilityCondition } = await import('../src/services/feedAccess.service.js');
  assert.deepEqual(visibilityCondition(null), { visibility: 'public' });
  const cond = visibilityCondition(viewer, [AUTHOR]);
  const followersBranch = cond.$or.find((b) => b.visibility === 'followers');
  assert.deepEqual(followersBranch.authorId.$in, [VIEWER, AUTHOR]);
  assert.ok(cond.$or.some((b) => b.authorId === VIEWER));
});

test('assertCanViewPost enforces visibility, block, banned, draft', async () => {
  const { assertCanViewPost } = await import('../src/services/feedAccess.service.js');
  const { Follow } = await import('../src/models/Follow.js');
  const { User } = await import('../src/models/User.js');
  const { UserBlock } = await import('../src/models/UserBlock.js');

  const base = { authorId: AUTHOR, status: 'published', visibility: 'public' };
  await withStubs([
    [User, 'findById', () => chain({ status: 'active' })],
    [UserBlock, 'exists', async () => null],
    [Follow, 'exists', async () => null],
  ], async () => {
    await assertCanViewPost(base, null); // public + anonymous ok
    await assert.rejects(
      () => assertCanViewPost({ ...base, visibility: 'members' }, null),
      (e) => e.statusCode === 404
    );
    await assert.rejects(
      () => assertCanViewPost({ ...base, visibility: 'followers' }, viewer),
      (e) => e.statusCode === 404
    );
    await assert.rejects(
      () => assertCanViewPost({ ...base, status: 'draft' }, viewer),
      (e) => e.statusCode === 403
    );
    await assertCanViewPost({ ...base, status: 'draft', visibility: 'followers' }, { id: AUTHOR, role: 'member' });
    await assertCanViewPost({ ...base, visibility: 'followers' }, { id: OTHER, role: 'admin' });
  });

  // Follower of the author may see followers-visibility posts.
  await withStubs([
    [User, 'findById', () => chain({ status: 'active' })],
    [UserBlock, 'exists', async () => null],
    [Follow, 'exists', async (filter) => {
      assert.equal(String(filter.followerId), VIEWER);
      assert.equal(String(filter.followingId), AUTHOR);
      return { _id: OTHER };
    }],
  ], async () => {
    await assertCanViewPost({ ...base, visibility: 'followers' }, viewer);
  });

  // Blocked (either direction) and banned authors are hidden with 404.
  await withStubs([
    [User, 'findById', () => chain({ status: 'active' })],
    [UserBlock, 'exists', async () => ({ _id: OTHER })],
  ], async () => {
    await assert.rejects(() => assertCanViewPost(base, viewer), (e) => e.statusCode === 404);
  });
  await withStubs([
    [User, 'findById', () => chain({ status: 'banned' })],
    [UserBlock, 'exists', async () => null],
  ], async () => {
    await assert.rejects(() => assertCanViewPost(base, viewer), (e) => e.statusCode === 404);
    await assertCanViewPost(base, { id: OTHER, role: 'moderator' }); // moderator exception
  });
});

test('listFeed cursor pagination returns nextCursor/hasMore and keyset filter', async () => {
  const { postService } = await import('../src/services/post.service.js');
  const { Post } = await import('../src/models/Post.js');
  const { Follow } = await import('../src/models/Follow.js');
  const { User } = await import('../src/models/User.js');
  const { UserBlock } = await import('../src/models/UserBlock.js');
  const { CommunityGroup } = await import('../src/models/CommunityGroup.js');
  const { CommunityGroupMember } = await import('../src/models/CommunityGroupMember.js');

  const mk = (n, pinned) => ({
    _id: `507f1f77bcf86cd79943902${n}`, authorId: { _id: AUTHOR }, mediaIds: [],
    isPinned: pinned, createdAt: new Date(Date.UTC(2026, 11, 28 - n)),
  });
  const filters = [];
  let countCalls = 0;
  let pageItems = [mk(1, true), mk(2, false), mk(3, false)];
  await withStubs([
    [Follow, 'find', () => chain([])],
    [UserBlock, 'find', () => chain([])],
    [User, 'find', () => chain([])],
    [CommunityGroup, 'find', () => chain([])],
    [CommunityGroupMember, 'find', () => chain([])],
    [Post, 'find', (filter) => {
      filters.push(filter);
      const q = chain(pageItems);
      q.limit = (n) => chain(pageItems.slice(0, n));
      return q;
    }],
    [Post, 'countDocuments', async () => { countCalls += 1; return 10; }],
  ], async () => {
    const first = await postService.listFeed({ viewer: null, feed: 'all', limit: 2 });
    assert.equal(first.items.length, 2);
    assert.equal(first.hasMore, true);
    assert.ok(first.nextCursor);
    assert.equal(first.total, 10);
    // Anonymous feed is public-only.
    assert.ok(JSON.stringify(filters[0]).includes('"visibility":"public"'));

    pageItems = [mk(3, false)];
    const second = await postService.listFeed({ viewer: null, feed: 'all', limit: 2, cursor: first.nextCursor });
    assert.equal(second.items.length, 1);
    assert.equal(second.hasMore, false);
    assert.equal(second.nextCursor, null);
    assert.equal(second.total, null); // cursor mode skips countDocuments
    assert.equal(countCalls, 1); // only the offset-mode first page counted
    const keyset = filters[1].$and[filters[1].$and.length - 1];
    assert.ok(Array.isArray(keyset.$or));
    assert.deepEqual(keyset.$or[0], { isPinned: { $lt: false } });

    await assert.rejects(
      () => postService.listFeed({ viewer: null, feed: 'saved' }),
      (e) => e.statusCode === 401
    );
    await assert.rejects(
      () => postService.listFeed({ viewer: null, feed: 'drafts' }),
      (e) => e.statusCode === 401
    );

    pageItems = [];
    await postService.listFeed({ viewer, feed: 'drafts', limit: 5 });
    const draftFilter = JSON.stringify(filters[filters.length - 1]);
    assert.ok(draftFilter.includes('"status":"draft"'));
    assert.ok(draftFilter.includes(VIEWER));
  });
});

test('toggleReaction: atomic branches, counters only on change, notification on new', async () => {
  const { postService } = await import('../src/services/post.service.js');
  const { Post } = await import('../src/models/Post.js');
  const { Reaction } = await import('../src/models/Reaction.js');
  const { User } = await import('../src/models/User.js');
  const { UserBlock } = await import('../src/models/UserBlock.js');
  const { Notification } = await import('../src/models/Notification.js');
  const { NotificationPreference } = await import('../src/models/NotificationPreference.js');

  const postDoc = {
    _id: POST_ID, authorId: AUTHOR, status: 'published', visibility: 'public',
    reactionCounts: { like: 1 }, totalReactions: 1,
  };
  const baseStubs = (extra) => [
    [Post, 'findOne', () => chain(postDoc)],
    [Post, 'findById', () => chain(postDoc)],
    [User, 'findById', () => chain({ status: 'active' })],
    [UserBlock, 'exists', async () => null],
    [User, 'find', () => chain([
      { _id: AUTHOR, status: 'active', deletedAt: null },
      { _id: VIEWER, status: 'active', deletedAt: null },
    ])],
    [Notification, 'findOneAndUpdate', async () => null],
    [Notification, 'findById', () => chain({ _id: OTHER, actorId: { _id: VIEWER, fullName: 'Viewer' } })],
    [Notification, 'countDocuments', async () => 1],
    [NotificationPreference, 'findOne', () => chain(null)],
    [User, 'updateOne', async (_f, update) => { userIncs.push(update.$inc); return {}; }],
    ...extra,
  ];
  let userIncs = [];

  // Toggle off: findOneAndDelete hits, counters decrement once.
  let incs = [];
  await withStubs(baseStubs([
    [Reaction, 'findOneAndDelete', async () => ({ type: 'like' })],
    [Post, 'updateOne', async (_f, update) => { incs.push(update.$inc); return {}; }],
  ]), async () => {
    const result = await postService.toggleReaction(POST_ID, viewer, 'like');
    assert.equal(result.reaction, null);
    assert.deepEqual(incs, [{ 'reactionCounts.like': -1, totalReactions: -1 }]);
    // Author's profile stat drops with the removed reaction.
    assert.deepEqual(userIncs, [{ 'stats.reactionsReceived': -1 }]);
  });

  // New reaction: upsert inserts, counters increment, author notified.
  incs = [];
  userIncs = [];
  const notifications = [];
  await withStubs(baseStubs([
    [Reaction, 'findOneAndDelete', async () => null],
    [Reaction, 'findOneAndUpdate', () => chain(null)],
    [Reaction, 'updateOne', async () => ({ upsertedCount: 1 })],
    [Post, 'updateOne', async (_f, update) => { incs.push(update.$inc); return {}; }],
    [Notification, 'exists', async () => null],
    [Notification, 'create', async (doc) => { notifications.push(doc); return doc; }],
  ]), async () => {
    const result = await postService.toggleReaction(POST_ID, viewer, 'love');
    assert.equal(result.reaction, 'love');
    assert.deepEqual(incs, [{ 'reactionCounts.love': 1, totalReactions: 1 }]);
    assert.equal(notifications.length, 1);
    assert.equal(notifications[0].type, 'reaction');
    assert.equal(String(notifications[0].recipientId), AUTHOR);
    assert.equal(notifications[0].link, `/posts/${POST_ID}`);
    assert.deepEqual(userIncs, [{ 'stats.reactionsReceived': 1 }]);
  });

  // E11000 race: no counter change, stored reaction reported, no throw.
  incs = [];
  userIncs = [];
  await withStubs(baseStubs([
    [Reaction, 'findOneAndDelete', async () => null],
    [Reaction, 'findOneAndUpdate', () => chain(null)],
    [Reaction, 'updateOne', async () => { const e = new Error('dup'); e.code = 11000; throw e; }],
    [Reaction, 'findOne', () => chain({ type: 'love' })],
    [Post, 'updateOne', async (_f, update) => { incs.push(update.$inc); return {}; }],
  ]), async () => {
    const result = await postService.toggleReaction(POST_ID, viewer, 'love');
    assert.equal(result.reaction, 'love');
    assert.deepEqual(incs, []);
    assert.deepEqual(userIncs, []);
  });

  // Blocked author's post: 404 before any reaction write.
  let deleteCalled = false;
  await withStubs([
    [Post, 'findOne', () => chain(postDoc)],
    [User, 'findById', () => chain({ status: 'active' })],
    [UserBlock, 'exists', async () => ({ _id: OTHER })],
    [Reaction, 'findOneAndDelete', async () => { deleteCalled = true; return null; }],
  ], async () => {
    await assert.rejects(
      () => postService.toggleReaction(POST_ID, viewer, 'like'),
      (e) => e.statusCode === 404
    );
    assert.equal(deleteCalled, false);
  });
});

test('createComment notifies author + mentions; commentsEnabled enforced', async () => {
  const { commentService } = await import('../src/services/comment.service.js');
  const { Comment } = await import('../src/models/Comment.js');
  const { CommunitySettings } = await import('../src/models/CommunitySettings.js');
  const { Notification } = await import('../src/models/Notification.js');
  const { NotificationPreference } = await import('../src/models/NotificationPreference.js');
  const { Post } = await import('../src/models/Post.js');
  const { User } = await import('../src/models/User.js');
  const { UserBlock } = await import('../src/models/UserBlock.js');

  const postDoc = { _id: POST_ID, authorId: AUTHOR, status: 'published', visibility: 'public' };
  const notifications = [];
  await withStubs([
    [Post, 'findOne', () => chain(postDoc)],
    [Post, 'updateOne', async () => ({})],
    [User, 'findById', () => chain({ status: 'active' })],
    [User, 'find', (q) => chain(q.username
      ? [{ _id: OTHER, username: 'mentioned' }]
      : [
          { _id: AUTHOR, status: 'active', deletedAt: null },
          { _id: VIEWER, status: 'active', deletedAt: null },
          { _id: OTHER, status: 'active', deletedAt: null },
        ])],
    [User, 'updateOne', async () => ({})],
    [UserBlock, 'exists', async () => null],
    [UserBlock, 'find', () => chain([])],
    [CommunitySettings, 'findOne', () => chain({ commentsEnabled: true, postingEnabled: true, maxPostImages: 4 })],
    [Comment, 'create', async (doc) => ({ _id: MEDIA_ID, ...doc, createdAt: new Date() })],
    [Notification, 'exists', async () => null],
    [Notification, 'findOneAndUpdate', async () => null],
    [Notification, 'findById', () => chain({ _id: MEDIA_ID, actorId: { _id: VIEWER, fullName: 'Viewer' } })],
    [Notification, 'countDocuments', async () => 1],
    [Notification, 'create', async (doc) => { notifications.push(doc); return { ...doc, _id: MEDIA_ID }; }],
    [NotificationPreference, 'findOne', () => chain(null)],
  ], async () => {
    await commentService.createComment(POST_ID, viewer, 'Great post @mentioned !');
    assert.deepEqual(notifications.map((n) => n.type).sort(), ['comment', 'mention']);
    assert.equal(String(notifications.find((n) => n.type === 'comment').recipientId), AUTHOR);
    assert.equal(String(notifications.find((n) => n.type === 'mention').recipientId), OTHER);
  });

  await withStubs([
    [Post, 'findOne', () => chain(postDoc)],
    [User, 'findById', () => chain({ status: 'active' })],
    [UserBlock, 'exists', async () => null],
    [CommunitySettings, 'findOne', () => chain({ commentsEnabled: false })],
  ], async () => {
    await assert.rejects(
      () => commentService.createComment(POST_ID, viewer, 'hi'),
      (e) => e.code === 'COMMENTS_DISABLED'
    );
  });
});

test('createPost media ownership + posting settings + max images', async () => {
  const { postService } = await import('../src/services/post.service.js');
  const { CommunitySettings } = await import('../src/models/CommunitySettings.js');
  const { Post } = await import('../src/models/Post.js');
  const { PostMedia } = await import('../src/models/PostMedia.js');
  const { User } = await import('../src/models/User.js');

  const settings = (over) => [CommunitySettings, 'findOne', () => chain({
    postingEnabled: true, commentsEnabled: true, maxPostImages: 4, ...over,
  })];
  const data = {
    content: 'hello', postType: 'general', category: 'books',
    visibility: 'public', status: 'published', mediaIds: [MEDIA_ID], media: [],
  };

  // Media not owned / already attached -> 403, no post created.
  let postCreated = false;
  await withStubs([
    settings({}),
    [Post, 'find', () => chain([])],
    [PostMedia, 'find', () => chain([])],
    [Post, 'create', async () => { postCreated = true; }],
  ], async () => {
    await assert.rejects(
      () => postService.createPost(VIEWER, data, viewer),
      (e) => e.code === 'MEDIA_NOT_OWNED'
    );
    assert.equal(postCreated, false);
  });

  // Owned unattached media attaches to the new post.
  let attachFilter = null;
  await withStubs([
    settings({}),
    [Post, 'find', () => chain([])],
    [PostMedia, 'find', () => chain([{ _id: MEDIA_ID, url: 'u', providerFileId: 'p', alt: '' }])],
    [PostMedia, 'updateMany', async (filter) => { attachFilter = filter; return { modifiedCount: 1 }; }],
    [Post, 'create', async (doc) => ({ _id: POST_ID, ...doc, toObject() { return { _id: POST_ID, ...doc }; } })],
    [User, 'updateOne', async () => ({})],
  ], async () => {
    const post = await postService.createPost(VIEWER, data, viewer);
    assert.equal(post.media.length, 1);
    assert.deepEqual(attachFilter.$or[0], { postId: null });
    assert.equal(String(attachFilter.ownerId), VIEWER);
  });

  // postingEnabled=false blocks publishing but allows drafts.
  await withStubs([
    settings({ postingEnabled: false }),
    [Post, 'create', async (doc) => ({ _id: POST_ID, ...doc, toObject() { return { _id: POST_ID }; } })],
  ], async () => {
    await assert.rejects(
      () => postService.createPost(VIEWER, { ...data, mediaIds: [] }, viewer),
      (e) => e.code === 'POSTING_DISABLED'
    );
    const draft = await postService.createPost(
      VIEWER, { ...data, mediaIds: [], status: 'draft' }, viewer
    );
    assert.ok(draft._id);
  });

  // maxPostImages enforced before any media lookup.
  await withStubs([settings({ maxPostImages: 1 })], async () => {
    await assert.rejects(
      () => postService.createPost(VIEWER, { ...data, mediaIds: [MEDIA_ID, OTHER] }, viewer),
      (e) => e.code === 'TOO_MANY_IMAGES'
    );
  });
});

test('draft->published update adjusts postsCount; admin moderate counters', async () => {
  const { postService } = await import('../src/services/post.service.js');
  const { adminService } = await import('../src/services/admin.service.js');
  const { AuditLog } = await import('../src/models/AuditLog.js');
  const { Comment } = await import('../src/models/Comment.js');
  const { CommunitySettings } = await import('../src/models/CommunitySettings.js');
  const { ModerationAction } = await import('../src/models/ModerationAction.js');
  const { Post } = await import('../src/models/Post.js');
  const { User } = await import('../src/models/User.js');

  const incs = [];
  const draft = {
    _id: POST_ID, authorId: VIEWER, status: 'draft', deletedAt: null, mediaIds: [],
    async save() { return this; },
    async populate() {
      this.authorId = { _id: VIEWER, fullName: 'Viewer', username: 'viewer' };
      return this;
    },
    toObject() { return { ...this }; },
  };
  const { Reaction } = await import('../src/models/Reaction.js');
  const { Bookmark } = await import('../src/models/Bookmark.js');
  await withStubs([
    [Post, 'findOne', async () => draft],
    [CommunitySettings, 'findOne', () => chain({ postingEnabled: true })],
    [User, 'updateOne', async (_f, u) => { incs.push(u.$inc); return {}; }],
    [Reaction, 'find', () => chain([])],
    [Reaction, 'countDocuments', async () => 0],
    [Bookmark, 'find', () => chain([])],
  ], async () => {
    const updated = await postService.updatePost(POST_ID, viewer, { status: 'published' });
    assert.deepEqual(incs, [{ 'stats.postsCount': 1 }]);
    assert.equal(updated.authorId.fullName, 'Viewer'); // populated author
    assert.deepEqual(updated.media, []);
    assert.equal(updated.myReaction, null);
    assert.equal(updated.isBookmarked, false);
  });

  // Admin remove of a published post decrements author postsCount.
  incs.length = 0;
  const published = {
    _id: POST_ID, authorId: AUTHOR, status: 'published', deletedAt: null, isPinned: true,
    async save() { return this; }, toObject() { return { _id: POST_ID }; },
  };
  await withStubs([
    [Post, 'findById', async () => published],
    [User, 'updateOne', async (_f, u) => { incs.push(u.$inc); return { modifiedCount: 1 }; }],
    [Reaction, 'countDocuments', async () => 2],
    [AuditLog, 'create', async () => ({})],
    [ModerationAction, 'create', async () => ({})],
  ], async () => {
    await adminService.moderatePost({ id: OTHER, role: 'admin' }, POST_ID, 'remove', 'spam', '127.0.0.1');
    assert.deepEqual(incs, [
      { 'stats.postsCount': -1 },
      { 'stats.reactionsReceived': -2 },
    ]);
  });

  // Admin remove of a reply decrements commentCount/commentsCount/replyCount.
  const commentIncs = [];
  const { CommentReaction } = await import('../src/models/CommentReaction.js');
  const reply = {
    _id: MEDIA_ID, postId: POST_ID, authorId: AUTHOR, parentCommentId: OTHER, deletedAt: null,
    async save() { return this; }, toObject() { return { _id: MEDIA_ID }; },
  };
  await withStubs([
    [Comment, 'findById', async () => reply],
    [Comment, 'find', () => chain([])], // no live replies under it
    [CommentReaction, 'find', () => chain([])],
    [Comment, 'updateOne', async (_f, u) => { commentIncs.push(u.$inc); return {}; }],
    [Post, 'updateOne', async (_f, u) => { commentIncs.push(u.$inc); return {}; }],
    [User, 'updateOne', async (_f, u) => { commentIncs.push(u.$inc); return {}; }],
    [AuditLog, 'create', async () => ({})],
    [ModerationAction, 'create', async () => ({})],
  ], async () => {
    await adminService.moderateComment({ id: OTHER, role: 'admin' }, MEDIA_ID, 'remove', 'spam', '127.0.0.1');
    assert.ok(commentIncs.some((i) => i.commentCount === -1));
    assert.ok(commentIncs.some((i) => i['stats.commentsCount'] === -1));
    assert.ok(commentIncs.some((i) => i.replyCount === -1));
  });
});

test('orphan media sweep deletes >24h unattached media only', async () => {
  const { runOrphanMediaSweep } = await import('../src/jobs/orphanMedia.job.js');
  const { PostMedia } = await import('../src/models/PostMedia.js');

  let seenFilter = null;
  let deleteFilter = null;
  const cloudinaryDeleted = [];
  const now = new Date('2026-12-28T12:00:00.000Z');
  await withStubs([
    [PostMedia, 'find', (filter) => {
      seenFilter = filter;
      return chain([
        { _id: MEDIA_ID, provider: 'cloudinary', providerFileId: 'pathshala-cbs/posts/a' },
        { _id: OTHER, provider: 'google_drive', providerFileId: 'drive-1' },
      ]);
    }],
    [PostMedia, 'deleteMany', async (filter) => { deleteFilter = filter; return { deletedCount: 2 }; }],
  ], async () => {
    const result = await runOrphanMediaSweep({
      now,
      provider: { deleteFile: async ({ publicId }) => { cloudinaryDeleted.push(publicId); } },
    });
    assert.deepEqual(result, { scanned: 2, deleted: 2 });
    assert.equal(seenFilter.postId, null);
    assert.equal(seenFilter.createdAt.$lt.toISOString(), '2026-12-27T12:00:00.000Z');
    assert.deepEqual(cloudinaryDeleted, ['pathshala-cbs/posts/a']);
    assert.equal(deleteFilter.postId, null); // re-checked at delete time
  });
});

test('indexes: post text + feed compounds, bookmark saved-feed', async () => {
  const { Post } = await import('../src/models/Post.js');
  const { Bookmark } = await import('../src/models/Bookmark.js');
  const postIndexes = Post.schema.indexes().map(([keys]) => keys);
  assert.ok(postIndexes.some((k) => k.content === 'text'));
  assert.ok(postIndexes.some((k) => k.totalReactions === -1 && k.createdAt === -1 && k._id === -1));
  assert.ok(postIndexes.some((k) => k.visibility === 1 && k.isPinned === -1));
  assert.ok(postIndexes.some((k) => k.authorId === 1 && k.status === 1));
  const bookmarkIndexes = Bookmark.schema.indexes().map(([keys]) => keys);
  assert.ok(bookmarkIndexes.some((k) => k.userId === 1 && k.createdAt === -1));
});

test('routes wire rate limits, new endpoints, search $text', () => {
  const posts = readFileSync(new URL('../src/routes/posts.routes.js', import.meta.url), 'utf8');
  for (const needle of [
    'postCreateRateLimiter', 'commentRateLimiter', 'reactionRateLimiter',
    'uploadRateLimiter', "'/:id/share'", "'/:id/reactions'",
    "validate(feedQuerySchema, 'query')",
  ]) {
    assert.ok(posts.includes(needle), needle);
  }
  const comments = readFileSync(new URL('../src/routes/comments.routes.js', import.meta.url), 'utf8');
  assert.ok(comments.includes('commentRateLimiter'));
  assert.ok(comments.includes('reactionRateLimiter'));
  const search = readFileSync(new URL('../src/routes/search.routes.js', import.meta.url), 'utf8');
  assert.ok(search.includes('$text'));
  assert.ok(search.includes('optionalAuth'));
  const server = readFileSync(new URL('../src/server.js', import.meta.url), 'utf8');
  assert.ok(server.includes('startOrphanMediaJob()'));
  const sockets = readFileSync(new URL('../src/sockets/index.js', import.meta.url), 'utf8');
  assert.ok(sockets.includes("socket.on('post:join'"));
  assert.ok(sockets.includes('export function emitToPost'));
});
