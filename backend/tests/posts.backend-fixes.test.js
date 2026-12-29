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
const COMMENT_ID = '507f1f77bcf86cd799439016';
const REPLY_ID = '507f1f77bcf86cd799439017';
const REPLY2_ID = '507f1f77bcf86cd799439018';
const MOD = '507f1f77bcf86cd799439019';
const BANNED = '507f1f77bcf86cd79943901a';
const viewer = { id: VIEWER, role: 'member', username: 'viewer' };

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

test('social.validator: media width/height nullish, update bookMeta partial/null', async () => {
  const { createPostSchema, updatePostSchema } = await import('../src/validators/social.validator.js');
  const base = { content: 'hi', category: 'books' };
  const media = {
    url: 'https://res.cloudinary.com/demo/image/upload/x.jpg',
    publicId: 'pathshala-cbs/posts/x',
    width: null, height: null,
  };
  const parsed = createPostSchema.parse({ ...base, media: [media] });
  assert.equal(parsed.media[0].width, null);
  assert.equal(parsed.media[0].height, null);
  assert.equal(createPostSchema.parse({ ...base, media: [{ ...media, width: '800' }] }).media[0].width, 800);
  assert.throws(() => createPostSchema.parse({ ...base, media: [{ ...media, width: 0 }] }));

  assert.deepEqual(updatePostSchema.parse({ bookMeta: { rating: 4 } }).bookMeta, { rating: 4 });
  assert.equal(updatePostSchema.parse({ bookMeta: null }).bookMeta, null);
  assert.deepEqual(
    updatePostSchema.parse({ bookMeta: { title: 'T', bookAuthor: 'A', rating: 5 } }).bookMeta,
    { title: 'T', bookAuthor: 'A', rating: 5 }
  );
  assert.throws(() => updatePostSchema.parse({ bookMeta: { rating: 9 } }));
});

test('updatePost: bookMeta merge/clear, populated author+media, viewer state', async () => {
  const { postService } = await import('../src/services/post.service.js');
  const { Post } = await import('../src/models/Post.js');
  const { Reaction } = await import('../src/models/Reaction.js');
  const { Bookmark } = await import('../src/models/Bookmark.js');

  const mkPost = () => ({
    _id: POST_ID, authorId: VIEWER, status: 'published', deletedAt: null,
    content: 'old', category: 'books', visibility: 'public',
    bookMeta: { title: 'Old Title', bookAuthor: 'Writer', rating: 3 },
    mediaIds: [MEDIA_ID],
    async save() { return this; },
    async populate() {
      this.authorId = { _id: VIEWER, fullName: 'Viewer', username: 'viewer', avatarUrl: 'a' };
      this.mediaIds = [{ _id: MEDIA_ID, url: 'https://img/x.jpg', providerFileId: 'p', alt: '', width: 10, height: 10 }];
      return this;
    },
    toObject() { return { ...this }; },
  });
  let post = mkPost();
  await withStubs([
    [Post, 'findOne', async () => post],
    [Reaction, 'find', () => chain([{ postId: POST_ID, type: 'love' }])],
    [Bookmark, 'find', () => chain([{ postId: POST_ID }])],
  ], async () => {
    const updated = await postService.updatePost(POST_ID, viewer, { bookMeta: { rating: 5 } });
    assert.deepEqual(updated.bookMeta, { title: 'Old Title', bookAuthor: 'Writer', rating: 5 });
    assert.equal(updated.authorId.fullName, 'Viewer');
    assert.equal(updated.media.length, 1);
    assert.equal(updated.media[0].url, 'https://img/x.jpg');
    assert.deepEqual(updated.mediaIds, [MEDIA_ID]);
    assert.equal(updated.myReaction, 'love');
    assert.equal(updated.isBookmarked, true);

    post = mkPost();
    const cleared = await postService.updatePost(POST_ID, viewer, { bookMeta: null });
    assert.equal(cleared.bookMeta, null); // explicit null = cleared
  });
});

test('latest feed: recency sort without isPinned, 2-key cursor, no count', async () => {
  const { postService } = await import('../src/services/post.service.js');
  const { Post } = await import('../src/models/Post.js');
  const { Follow } = await import('../src/models/Follow.js');
  const { User } = await import('../src/models/User.js');
  const { UserBlock } = await import('../src/models/UserBlock.js');
  const { Reaction } = await import('../src/models/Reaction.js');
  const { Bookmark } = await import('../src/models/Bookmark.js');
  const { CommunityGroup } = await import('../src/models/CommunityGroup.js');
  const { CommunityGroupMember } = await import('../src/models/CommunityGroupMember.js');

  const mk = (n) => ({
    _id: `507f1f77bcf86cd79943902${n}`, authorId: { _id: AUTHOR }, mediaIds: [],
    isPinned: n === 2, createdAt: new Date(Date.UTC(2026, 11, 28 - n)),
  });
  let items = [mk(1), mk(2), mk(3)];
  const sorts = [];
  const filters = [];
  let countCalls = 0;
  await withStubs([
    [Follow, 'find', () => chain([])],
    [UserBlock, 'find', () => chain([])],
    [User, 'find', () => chain([])],
    [Post, 'find', (filter) => {
      filters.push(filter);
      const q = chain(items);
      q.sort = (spec) => { sorts.push(spec); return q; };
      q.limit = (n) => chain(items.slice(0, n));
      return q;
    }],
    [Post, 'countDocuments', async () => { countCalls += 1; return 99; }],
    [Reaction, 'find', () => chain([])],
    [Bookmark, 'find', () => chain([])],
    [CommunityGroup, 'find', () => chain([])],
    [CommunityGroupMember, 'find', () => chain([])],
  ], async () => {
    const first = await postService.listFeed({ viewer, feed: 'latest', limit: 2 });
    assert.deepEqual(sorts[0], { createdAt: -1, _id: -1 });
    assert.equal(first.items.length, 2);
    assert.equal(first.hasMore, true);
    assert.equal(first.total, 99); // offset first page still counts

    items = [mk(3)];
    const second = await postService.listFeed({
      viewer, feed: 'latest', limit: 2, cursor: first.nextCursor,
    });
    assert.equal(second.total, null);
    assert.equal(countCalls, 1); // cursor page skipped countDocuments
    const keyset = filters[1].$and[filters[1].$and.length - 1];
    assert.equal(keyset.$or.length, 2); // createdAt + _id only
    assert.ok(!JSON.stringify(keyset).includes('isPinned'));
  });
});

test('feedAudienceIds respects visibility, blocks, banned, moderators', async () => {
  const { feedAudienceIds } = await import('../src/services/post.service.js');
  const { Follow } = await import('../src/models/Follow.js');
  const { User } = await import('../src/models/User.js');
  const { UserBlock } = await import('../src/models/UserBlock.js');

  const online = [AUTHOR, VIEWER, OTHER, MOD, BANNED].map((id) => ({ id, role: 'member' }));
  const users = [
    { _id: AUTHOR, status: 'active', role: 'member' },
    { _id: VIEWER, status: 'active', role: 'member' },
    { _id: OTHER, status: 'active', role: 'member' }, // blocked by author
    { _id: MOD, status: 'active', role: 'moderator' },
    { _id: BANNED, status: 'banned', role: 'member' },
  ];
  await withStubs([
    [User, 'find', () => chain(users)],
    [UserBlock, 'find', () => chain([{ blockerId: AUTHOR, blockedId: OTHER }])],
    [Follow, 'find', () => chain([{ followerId: VIEWER }])],
  ], async () => {
    // Public/members: all online members except blocked + banned recipients.
    assert.deepEqual(
      (await feedAudienceIds({ authorId: AUTHOR, visibility: 'public' }, online)).sort(),
      [AUTHOR, MOD, VIEWER].sort()
    );
    assert.deepEqual(
      (await feedAudienceIds({ authorId: AUTHOR, visibility: 'members' }, online)).sort(),
      [AUTHOR, MOD, VIEWER].sort()
    );
    // Followers: follower + author + moderator only.
    assert.deepEqual(
      (await feedAudienceIds({ authorId: AUTHOR, visibility: 'followers' }, online)).sort(),
      [AUTHOR, MOD, VIEWER].sort()
    );
  });

  // Nobody online -> no audience (and no queries needed).
  assert.deepEqual(await feedAudienceIds({ authorId: AUTHOR, visibility: 'public' }, []), []);

  // Banned author: only author + moderators hear about it.
  const bannedAuthorUsers = users.map((u) =>
    u._id === AUTHOR ? { ...u, status: 'banned' } : u
  );
  await withStubs([
    [User, 'find', () => chain(bannedAuthorUsers)],
    [UserBlock, 'find', () => chain([])],
    [Follow, 'find', () => chain([])],
  ], async () => {
    assert.deepEqual(
      (await feedAudienceIds({ authorId: AUTHOR, visibility: 'public' }, online)).sort(),
      [AUTHOR, MOD].sort()
    );
  });
});

test('parent comment delete cascades to replies, counts 1+replies per author', async () => {
  const { commentService } = await import('../src/services/comment.service.js');
  const { Comment } = await import('../src/models/Comment.js');
  const { CommentReaction } = await import('../src/models/CommentReaction.js');
  const { Post } = await import('../src/models/Post.js');
  const { User } = await import('../src/models/User.js');

  const parent = {
    _id: COMMENT_ID, postId: POST_ID, authorId: VIEWER, parentCommentId: null,
    deletedAt: null, async save() { return this; },
  };
  const replies = [
    { _id: REPLY_ID, authorId: OTHER, parentCommentId: COMMENT_ID },
    { _id: REPLY2_ID, authorId: VIEWER, parentCommentId: COMMENT_ID },
  ];
  let findCalls = 0;
  const incs = [];
  let updateManyFilter = null;
  await withStubs([
    [Comment, 'findOne', async () => parent],
    [Comment, 'find', () => chain(findCalls++ === 0 ? replies : [])],
    [CommentReaction, 'find', () => chain([])],
    [Comment, 'updateMany', async (filter) => { updateManyFilter = filter; return { modifiedCount: 2 }; }],
    [Comment, 'updateOne', async (_f, u) => { incs.push(['comment', u.$inc]); return {}; }],
    [Post, 'updateOne', async (_f, u) => { incs.push(['post', u.$inc]); return {}; }],
    [Post, 'findById', () => chain({ groupId: null })],
    [User, 'updateOne', async (f, u) => { incs.push([String(f._id), u.$inc]); return {}; }],
  ], async () => {
    const result = await commentService.deleteComment(COMMENT_ID, viewer);
    assert.equal(result.deleted, true);
    assert.equal(result.deletedCount, 3);
    assert.deepEqual(result.deletedReplyIds.sort(), [REPLY_ID, REPLY2_ID].sort());
    assert.ok(parent.deletedAt instanceof Date);
    assert.deepEqual(updateManyFilter._id.$in.sort(), [REPLY_ID, REPLY2_ID].sort());
    assert.deepEqual(incs.find(([k]) => k === 'post')[1], { commentCount: -3 });
    assert.deepEqual(incs.find(([k]) => k === VIEWER)[1], { 'stats.commentsCount': -2 });
    assert.deepEqual(incs.find(([k]) => k === OTHER)[1], { 'stats.commentsCount': -1 });
  });
});

test('admin remove of parent comment cascades the same way', async () => {
  const { adminService } = await import('../src/services/admin.service.js');
  const { AuditLog } = await import('../src/models/AuditLog.js');
  const { Comment } = await import('../src/models/Comment.js');
  const { CommentReaction } = await import('../src/models/CommentReaction.js');
  const { ModerationAction } = await import('../src/models/ModerationAction.js');
  const { Post } = await import('../src/models/Post.js');
  const { User } = await import('../src/models/User.js');

  const parent = {
    _id: COMMENT_ID, postId: POST_ID, authorId: AUTHOR, parentCommentId: null,
    deletedAt: null, async save() { return this; }, toObject() { return { _id: COMMENT_ID }; },
  };
  let findCalls = 0;
  const incs = [];
  await withStubs([
    [Comment, 'findById', async () => parent],
    [Comment, 'find', () => chain(findCalls++ === 0
      ? [{ _id: REPLY_ID, authorId: OTHER, parentCommentId: COMMENT_ID }]
      : [])],
    [CommentReaction, 'find', () => chain([])],
    [Comment, 'updateMany', async () => ({ modifiedCount: 1 })],
    [Post, 'updateOne', async (_f, u) => { incs.push(['post', u.$inc]); return {}; }],
    [User, 'updateOne', async (f, u) => { incs.push([String(f._id), u.$inc]); return {}; }],
    [AuditLog, 'create', async () => ({})],
    [ModerationAction, 'create', async () => ({})],
  ], async () => {
    await adminService.moderateComment({ id: MOD, role: 'admin' }, COMMENT_ID, 'remove', 'spam', '127.0.0.1');
    assert.ok(parent.deletedAt instanceof Date);
    assert.deepEqual(incs.find(([k]) => k === 'post')[1], { commentCount: -2 });
    assert.deepEqual(incs.find(([k]) => k === AUTHOR)[1], { 'stats.commentsCount': -1 });
    assert.deepEqual(incs.find(([k]) => k === OTHER)[1], { 'stats.commentsCount': -1 });
  });
});

test('createComment populates author before emit/response', async () => {
  const { commentService } = await import('../src/services/comment.service.js');
  const { Comment } = await import('../src/models/Comment.js');
  const { CommunitySettings } = await import('../src/models/CommunitySettings.js');
  const { Notification } = await import('../src/models/Notification.js');
  const { NotificationPreference } = await import('../src/models/NotificationPreference.js');
  const { Post } = await import('../src/models/Post.js');
  const { User } = await import('../src/models/User.js');
  const { UserBlock } = await import('../src/models/UserBlock.js');

  let populateArgs = null;
  await withStubs([
    [Post, 'findOne', () => chain({ _id: POST_ID, authorId: AUTHOR, status: 'published', visibility: 'public' })],
    [Post, 'updateOne', async () => ({})],
    [User, 'findById', () => chain({ status: 'active' })],
    [User, 'updateOne', async () => ({})],
    [UserBlock, 'exists', async () => null],
    [CommunitySettings, 'findOne', () => chain({ commentsEnabled: true })],
    [Comment, 'create', async (doc) => ({
      _id: COMMENT_ID, ...doc, createdAt: new Date(),
      async populate(path, select) {
        populateArgs = [path, select];
        this.authorId = { _id: VIEWER, fullName: 'Viewer', username: 'viewer', avatarUrl: 'a' };
        return this;
      },
    })],
    [Notification, 'create', async (doc) => ({ ...doc, _id: COMMENT_ID })],
    [Notification, 'exists', async () => null],
    [Notification, 'findOneAndUpdate', async () => null],
    [Notification, 'findById', () => chain({ _id: COMMENT_ID, actorId: { _id: VIEWER, fullName: 'Viewer' } })],
    [Notification, 'countDocuments', async () => 1],
    [User, 'find', () => chain([
      { _id: AUTHOR, status: 'active', deletedAt: null },
      { _id: VIEWER, status: 'active', deletedAt: null },
    ])],
    [NotificationPreference, 'findOne', () => chain(null)],
  ], async () => {
    const comment = await commentService.createComment(POST_ID, viewer, 'hello');
    assert.deepEqual(populateArgs, ['authorId', 'fullName username avatarUrl']);
    assert.equal(comment.authorId.fullName, 'Viewer');
  });
});

test('comments cursor mode skips countDocuments', async () => {
  const { commentService } = await import('../src/services/comment.service.js');
  const { encodeCursor } = await import('../src/utils/cursor.js');
  const { Comment } = await import('../src/models/Comment.js');
  const { Post } = await import('../src/models/Post.js');
  const { User } = await import('../src/models/User.js');
  const { UserBlock } = await import('../src/models/UserBlock.js');

  let countCalls = 0;
  await withStubs([
    [Post, 'findOne', () => chain({ _id: POST_ID, authorId: AUTHOR, status: 'published', visibility: 'public' })],
    [User, 'findById', () => chain({ status: 'active' })],
    [User, 'find', () => chain([])],
    [UserBlock, 'exists', async () => null],
    [UserBlock, 'find', () => chain([])],
    [Comment, 'find', () => chain([])],
    [Comment, 'countDocuments', async () => { countCalls += 1; return 5; }],
  ], async () => {
    const cursor = encodeCursor([new Date().toISOString(), COMMENT_ID]);
    const page = await commentService.listByPost(POST_ID, { cursor, viewer });
    assert.equal(page.total, null);
    assert.equal(countCalls, 0);
    const first = await commentService.listByPost(POST_ID, { viewer });
    assert.equal(first.total, 5);
    assert.equal(countCalls, 1);
  });
});

test('reaction notification dedupe window', async () => {
  const { createNotification, resetNotificationRateForTests } = await import('../src/services/notification.service.js');
  const { Notification } = await import('../src/models/Notification.js');
  const { NotificationPreference } = await import('../src/models/NotificationPreference.js');
  const { User } = await import('../src/models/User.js');
  const { UserBlock } = await import('../src/models/UserBlock.js');
  resetNotificationRateForTests();
  const activeUsers = () => chain([
    { _id: AUTHOR, status: 'active', deletedAt: null },
    { _id: VIEWER, status: 'active', deletedAt: null },
  ]);

  const created = [];
  let existsFilter = null;
  const args = {
    recipientId: AUTHOR, actorId: VIEWER, type: 'reaction',
    title: 't', link: `/posts/${POST_ID}`, prefKey: 'inAppReactions',
    dedupeWindowMs: 24 * 60 * 60 * 1000,
  };
  await withStubs([
    [NotificationPreference, 'findOne', () => chain(null)],
    [Notification, 'create', async (doc) => { created.push(doc); return doc; }],
    [Notification, 'exists', async (filter) => { existsFilter = filter; return { _id: OTHER }; }],
  ], async () => {
    assert.equal(await createNotification(args), null);
    assert.equal(created.length, 0);
    assert.ok(existsFilter.dedupeKey.includes(':reaction:'));
    assert.ok(existsFilter.dedupeKey.includes(`/posts/${POST_ID}`));
  });
  await withStubs([
    [NotificationPreference, 'findOne', () => chain(null)],
    [User, 'find', activeUsers],
    [UserBlock, 'exists', async () => null],
    [Notification, 'findOneAndUpdate', async () => null],
    [Notification, 'findById', () => chain({ _id: OTHER, actorId: { _id: VIEWER, fullName: 'Viewer' } })],
    [Notification, 'countDocuments', async () => 1],
    [Notification, 'create', async (doc) => { created.push(doc); return { ...doc, _id: OTHER }; }],
    [Notification, 'exists', async () => null],
  ], async () => {
    const result = await createNotification(args);
    assert.ok(result);
    assert.equal(result.actorId.fullName, 'Viewer'); // actor populated on create
    assert.equal(created.length, 1);
    assert.equal(created[0].groupKey, `reaction:/posts/${POST_ID}`);
    assert.ok(created[0].dedupeKey.includes(':reaction:'));
    assert.ok(created[0].expiresAt instanceof Date);
  });
});

test('indexes: postType compound + latest; delete/feed emits wired', async () => {
  const { Post } = await import('../src/models/Post.js');
  const indexes = Post.schema.indexes().map(([keys]) => keys);
  assert.ok(indexes.some((k) =>
    k.postType === 1 && k.status === 1 && k.deletedAt === 1 &&
    k.isPinned === -1 && k.createdAt === -1 && k._id === -1));
  assert.ok(indexes.some((k) =>
    k.status === 1 && k.deletedAt === 1 && k.createdAt === -1 && k._id === -1 &&
    !('isPinned' in k) && !('postType' in k) && !('category' in k)));

  const postService = readFileSync(new URL('../src/services/post.service.js', import.meta.url), 'utf8');
  assert.ok(postService.includes("'post:deleted'"));
  assert.ok(postService.includes("emitToFeedAudience(post, 'feed:new-post'"));
  assert.ok(!postService.includes('emitToFeed(')); // never broadcast feed posts
});
