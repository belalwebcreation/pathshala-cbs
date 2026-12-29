import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv();

const VIEWER = '507f1f77bcf86cd799439011';
const AUTHOR = '507f1f77bcf86cd799439012';
const OTHER = '507f1f77bcf86cd799439013';
const POST_ID = '507f1f77bcf86cd799439014';
const MEDIA_A = '507f1f77bcf86cd799439015';
const MEDIA_B = '507f1f77bcf86cd799439016';
const MEDIA_C = '507f1f77bcf86cd799439017';
const COMMENT_ID = '507f1f77bcf86cd799439018';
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

function mkPost(overrides = {}) {
  return {
    _id: POST_ID, authorId: VIEWER, status: 'published', deletedAt: null,
    content: 'old', postType: 'general', category: 'books', visibility: 'public',
    mediaIds: [MEDIA_A, MEDIA_B],
    saved: false,
    async save() { this.saved = true; return this; },
    async populate() {
      this.authorId = { _id: VIEWER, fullName: 'Viewer', username: 'viewer', avatarUrl: 'a' };
      this.mediaIds = this.mediaIds.map((id) => ({
        _id: id, url: `https://img/${id}.jpg`, providerFileId: `p/${id}`,
        alt: '', width: 10, height: 10,
      }));
      return this;
    },
    toObject() { return { ...this }; },
    ...overrides,
  };
}

test('updatePostSchema: postType + media forms, absent media stays undefined', async () => {
  const { updatePostSchema } = await import('../src/validators/social.validator.js');
  const bare = updatePostSchema.parse({ content: 'hi' });
  assert.equal(bare.mediaIds, undefined);
  assert.equal(bare.media, undefined);
  assert.equal(bare.postType, undefined);

  const full = updatePostSchema.parse({
    postType: 'review',
    mediaIds: [MEDIA_A],
    media: [{
      url: 'https://res.cloudinary.com/demo/image/upload/x.jpg',
      publicId: 'pathshala-cbs/posts/x',
    }],
  });
  assert.equal(full.postType, 'review');
  assert.deepEqual(full.mediaIds, [MEDIA_A]);
  assert.equal(full.media[0].publicId, 'pathshala-cbs/posts/x');
  assert.deepEqual(updatePostSchema.parse({ mediaIds: [] }).mediaIds, []);
  assert.throws(() => updatePostSchema.parse({ postType: 'nope' }));
  assert.throws(() => updatePostSchema.parse({ mediaIds: ['not-an-id'] }));
});

test('updatePost: postType, attach new, keep/reorder existing, delete removed', async () => {
  const { postService } = await import('../src/services/post.service.js');
  const { Post } = await import('../src/models/Post.js');
  const { PostMedia } = await import('../src/models/PostMedia.js');
  const { CommunitySettings } = await import('../src/models/CommunitySettings.js');
  const { Reaction } = await import('../src/models/Reaction.js');
  const { Bookmark } = await import('../src/models/Bookmark.js');
  const { cloudinaryProvider } = await import('../src/integrations/storage/CloudinaryStorageProvider.js');

  const post = mkPost();
  const current = [
    { _id: MEDIA_A, postId: POST_ID, ownerId: VIEWER, provider: 'cloudinary', providerFileId: 'p/a' },
    { _id: MEDIA_B, postId: POST_ID, ownerId: VIEWER, provider: 'cloudinary', providerFileId: 'p/b' },
  ];
  const desired = [
    current[0],
    { _id: MEDIA_C, postId: null, ownerId: VIEWER, provider: 'cloudinary', providerFileId: 'p/c' },
  ];
  const calls = { updateMany: [], deleteMany: [], cloudinary: [] };
  await withStubs([
    [Post, 'findOne', async () => post],
    [PostMedia, 'find', (filter) => chain(filter.postId ? current : desired)],
    [PostMedia, 'updateMany', async (filter, update) => {
      calls.updateMany.push([filter, update]);
      return { modifiedCount: 1 };
    }],
    [PostMedia, 'deleteMany', async (filter) => { calls.deleteMany.push(filter); return { deletedCount: 1 }; }],
    [PostMedia, 'countDocuments', async () => 0],
    [cloudinaryProvider, 'deleteFile', async ({ publicId }) => { calls.cloudinary.push(publicId); return { deleted: true }; }],
    [CommunitySettings, 'findOne', () => chain({ maxPostImages: 4 })],
    [Reaction, 'find', () => chain([])],
    [Bookmark, 'find', () => chain([])],
  ], async () => {
    const updated = await postService.updatePost(POST_ID, viewer, {
      postType: 'discussion',
      mediaIds: [MEDIA_C, MEDIA_A],
    });
    assert.equal(post.postType, 'discussion');
    assert.equal(post.saved, true);
    assert.deepEqual(updated.mediaIds, [MEDIA_C, MEDIA_A]);
    assert.equal(updated.media.length, 2);
    // Only the fresh upload was conditionally attached (owner + unattached).
    assert.equal(calls.updateMany.length, 1);
    assert.deepEqual(calls.updateMany[0][0]._id.$in, [MEDIA_C]);
    assert.equal(calls.updateMany[0][0].ownerId, VIEWER);
    assert.equal(calls.updateMany[0][0].postId, null);
    assert.equal(calls.updateMany[0][1].$set.postId, POST_ID);
    // Removed image: Cloudinary object destroyed, row deleted scoped to post.
    assert.deepEqual(calls.cloudinary, ['p/b']);
    assert.deepEqual(calls.deleteMany, [{ _id: { $in: [MEDIA_B] }, postId: POST_ID }]);
  });
});

test('updatePost: foreign / already-attached media rejected before any write', async () => {
  const { postService } = await import('../src/services/post.service.js');
  const { Post } = await import('../src/models/Post.js');
  const { PostMedia } = await import('../src/models/PostMedia.js');

  const post = mkPost();
  let writes = 0;
  await withStubs([
    [Post, 'findOne', async () => post],
    // Eligible query finds nothing: MEDIA_C belongs to someone else or is
    // attached to another post.
    [PostMedia, 'find', (filter) => chain(filter.postId ? [] : [])],
    [PostMedia, 'updateMany', async () => { writes += 1; return { modifiedCount: 1 }; }],
    [PostMedia, 'deleteMany', async () => { writes += 1; return { deletedCount: 0 }; }],
  ], async () => {
    await assert.rejects(
      postService.updatePost(POST_ID, viewer, { mediaIds: [MEDIA_C] }),
      (err) => err.code === 'MEDIA_NOT_OWNED'
    );
    assert.equal(writes, 0);
    assert.equal(post.saved, false);
  });
});

test('updatePost: mediaIds [] removes all; shared Cloudinary file is kept', async () => {
  const { postService } = await import('../src/services/post.service.js');
  const { Post } = await import('../src/models/Post.js');
  const { PostMedia } = await import('../src/models/PostMedia.js');
  const { CommunitySettings } = await import('../src/models/CommunitySettings.js');
  const { Reaction } = await import('../src/models/Reaction.js');
  const { Bookmark } = await import('../src/models/Bookmark.js');
  const { cloudinaryProvider } = await import('../src/integrations/storage/CloudinaryStorageProvider.js');

  const post = mkPost({ mediaIds: [MEDIA_A] });
  const calls = { deleteMany: [], cloudinary: [] };
  await withStubs([
    [Post, 'findOne', async () => post],
    [PostMedia, 'find', () => chain([
      { _id: MEDIA_A, postId: POST_ID, ownerId: VIEWER, provider: 'cloudinary', providerFileId: 'p/shared' },
    ])],
    [PostMedia, 'deleteMany', async (filter) => { calls.deleteMany.push(filter); return { deletedCount: 1 }; }],
    // Another surviving PostMedia row references the same Cloudinary object.
    [PostMedia, 'countDocuments', async () => 1],
    [cloudinaryProvider, 'deleteFile', async ({ publicId }) => { calls.cloudinary.push(publicId); return {}; }],
    [CommunitySettings, 'findOne', () => chain({ maxPostImages: 4 })],
    [Reaction, 'find', () => chain([])],
    [Bookmark, 'find', () => chain([])],
  ], async () => {
    const updated = await postService.updatePost(POST_ID, viewer, { mediaIds: [] });
    assert.deepEqual(updated.mediaIds, []);
    assert.deepEqual(updated.media, []);
    assert.deepEqual(calls.cloudinary, []); // shared file not destroyed
    assert.deepEqual(calls.deleteMany, [{ _id: { $in: [MEDIA_A] }, postId: POST_ID }]);
  });
});

test('listByAuthor: paginated, visibility/block-filtered post join', async () => {
  const { commentService } = await import('../src/services/comment.service.js');
  const { Comment } = await import('../src/models/Comment.js');
  const { CommentReaction } = await import('../src/models/CommentReaction.js');
  const { Follow } = await import('../src/models/Follow.js');
  const { User } = await import('../src/models/User.js');
  const { UserBlock } = await import('../src/models/UserBlock.js');
  const { CommunityGroup } = await import('../src/models/CommunityGroup.js');
  const { CommunityGroupMember } = await import('../src/models/CommunityGroupMember.js');

  const row = (id, day) => ({
    _id: id, content: 'nice', mentions: [], depth: 0, parentCommentId: null,
    postId: POST_ID, reactionCount: 1, replyCount: 0, editedAt: null,
    createdAt: new Date(Date.UTC(2026, 11, day)), updatedAt: new Date(),
    postAuthorId: OTHER, postContent: 'post body', postCategory: 'books',
    postType: 'general', postVisibility: 'public', postStatus: 'published',
    postCreatedAt: new Date(),
  });
  let pipeline = null;
  await withStubs([
    [User, 'findOne', () => chain({ _id: AUTHOR, fullName: 'Author', username: 'author', avatarUrl: 'a', status: 'active' })],
    [User, 'find', () => chain([])],
    [UserBlock, 'exists', async () => null],
    [UserBlock, 'find', () => chain([])],
    [Follow, 'find', () => chain([{ followingId: OTHER }])],
    [CommunityGroup, 'find', () => chain([])],
    [CommunityGroupMember, 'find', () => chain([])],
    [Comment, 'aggregate', async (p) => {
      pipeline = p;
      return [{ items: [row(COMMENT_ID, 28), row(MEDIA_A, 27)], total: [{ count: 5 }] }];
    }],
    [CommentReaction, 'find', () => chain([{ commentId: COMMENT_ID }])],
  ], async () => {
    const result = await commentService.listByAuthor(AUTHOR, { viewer, limit: 1 });
    assert.equal(result.items.length, 1);
    assert.equal(result.total, 5);
    assert.equal(result.hasMore, true);
    assert.ok(result.nextCursor);
    assert.equal(result.items[0].author.username, 'author');
    assert.equal(result.items[0].authorId._id, AUTHOR);
    assert.equal(result.items[0].likedByMe, true);
    assert.equal(result.items[0].post.content, 'post body');
    assert.equal(result.items[0].postContent, undefined);

    const [commentMatch, , , postMatchStage] = pipeline;
    assert.equal(String(commentMatch.$match.authorId), AUTHOR);
    assert.equal(commentMatch.$match.deletedAt, null);
    const postMatch = postMatchStage.$match;
    assert.equal(postMatch['post.deletedAt'], null);
    assert.equal(postMatch['post.status'], 'published');
    // Visibility $or rewritten onto the joined post with ObjectId authors.
    const followersBranch = postMatch.$or.find((b) => b['post.visibility'] === 'followers');
    assert.ok(followersBranch);
    assert.deepEqual(
      followersBranch['post.authorId'].$in.map(String).sort(),
      [VIEWER, OTHER].sort()
    );
    assert.equal(followersBranch['post.authorId'].$in[0].constructor.name, 'ObjectId');
  });
});

test('listByAuthor: blocked or banned author is 404; self sees drafts', async () => {
  const { commentService } = await import('../src/services/comment.service.js');
  const { Comment } = await import('../src/models/Comment.js');
  const { CommentReaction } = await import('../src/models/CommentReaction.js');
  const { User } = await import('../src/models/User.js');
  const { UserBlock } = await import('../src/models/UserBlock.js');

  let aggregateCalls = 0;
  const aggregate = async () => {
    aggregateCalls += 1;
    return [{ items: [], total: [] }];
  };

  await withStubs([
    [User, 'findOne', () => chain({ _id: AUTHOR, username: 'author', status: 'active' })],
    [UserBlock, 'exists', async () => ({ _id: OTHER })],
    [Comment, 'aggregate', aggregate],
  ], async () => {
    await assert.rejects(
      commentService.listByAuthor(AUTHOR, { viewer }),
      (err) => err.code === 'MEMBER_NOT_FOUND'
    );
  });

  await withStubs([
    [User, 'findOne', () => chain({ _id: AUTHOR, username: 'author', status: 'banned' })],
    [UserBlock, 'exists', async () => null],
    [Comment, 'aggregate', aggregate],
  ], async () => {
    await assert.rejects(
      commentService.listByAuthor(AUTHOR, { viewer }),
      (err) => err.code === 'MEMBER_NOT_FOUND'
    );
  });
  assert.equal(aggregateCalls, 0);

  // Self: no block/banned gate, no published/visibility restriction.
  let pipeline = null;
  await withStubs([
    [User, 'findOne', () => chain({ _id: VIEWER, username: 'viewer', status: 'active' })],
    [Comment, 'aggregate', async (p) => { pipeline = p; return [{ items: [], total: [] }]; }],
    [CommentReaction, 'find', () => chain([])],
  ], async () => {
    const result = await commentService.listByAuthor(VIEWER, { viewer });
    assert.deepEqual(result.items, []);
    assert.equal(result.total, 0);
    assert.deepEqual(pipeline[3].$match, { 'post.deletedAt': null });
  });

  await withStubs([
    [User, 'findOne', () => chain({ _id: AUTHOR, username: 'author', status: 'active' })],
    [UserBlock, 'exists', async () => null],
    [Comment, 'aggregate', aggregate],
  ], async () => {
    await assert.rejects(
      commentService.listByAuthor(AUTHOR, { viewer, cursor: 'bogus!!' }),
      (err) => err.code === 'INVALID_CURSOR'
    );
  });
});

test('updateComment: assertCommentsAllowed gate + comment_updated emit wiring', async () => {
  const { commentService } = await import('../src/services/comment.service.js');
  const { Comment } = await import('../src/models/Comment.js');
  const { Post } = await import('../src/models/Post.js');
  const { CommunitySettings } = await import('../src/models/CommunitySettings.js');

  const mkComment = () => ({
    _id: COMMENT_ID, postId: POST_ID, authorId: VIEWER, parentCommentId: null,
    content: 'old', mentions: [], depth: 0, reactionCount: 0, replyCount: 0,
    createdAt: new Date(), editedAt: null, saved: false,
    async save() { this.saved = true; return this; },
    async populate() {
      this.authorId = { _id: VIEWER, fullName: 'Viewer', username: 'viewer', avatarUrl: 'a' };
      return this;
    },
  });

  let comment = mkComment();
  await withStubs([
    [Comment, 'findOne', async () => comment],
    [Post, 'findById', () => chain({ groupId: null })],
    [CommunitySettings, 'findOne', () => chain({ commentsEnabled: false })],
  ], async () => {
    await assert.rejects(
      commentService.updateComment(COMMENT_ID, viewer, 'new @friend'),
      (err) => err.code === 'COMMENTS_DISABLED'
    );
    assert.equal(comment.saved, false);
    assert.equal(comment.content, 'old');
  });

  comment = mkComment();
  await withStubs([
    [Comment, 'findOne', async () => comment],
    [Post, 'findById', () => chain({ groupId: null })],
    [CommunitySettings, 'findOne', () => chain({ commentsEnabled: true })],
  ], async () => {
    const updated = await commentService.updateComment(COMMENT_ID, viewer, 'new @friend');
    assert.equal(updated.content, 'new @friend');
    assert.deepEqual(updated.mentions, ['friend']);
    assert.ok(updated.editedAt instanceof Date);
    assert.equal(updated.authorId.fullName, 'Viewer'); // populated for emit/response
  });

  const src = readFileSync(new URL('../src/services/comment.service.js', import.meta.url), 'utf8');
  assert.ok(src.includes("'post:comment_updated'"));
  assert.ok(src.includes("'comment_updated'"));
});

test('deletedCount present in delete socket payloads and returns', async () => {
  const commentSrc = readFileSync(new URL('../src/services/comment.service.js', import.meta.url), 'utf8');
  const adminSrc = readFileSync(new URL('../src/services/admin.service.js', import.meta.url), 'utf8');
  for (const src of [commentSrc, adminSrc]) {
    assert.ok(src.includes("'post:comment_deleted'"));
    assert.ok(src.includes('deletedCount'));
  }
  assert.ok(commentSrc.includes('return { deleted: true, deletedCount, deletedReplyIds }'));
  assert.ok(adminSrc.includes('deletedCount: cascade.deletedCount'));
});

test('polish: draft publish emits feed:new-post; cleared bookMeta returns null', async () => {
  const { postService } = await import('../src/services/post.service.js');
  const { Post } = await import('../src/models/Post.js');
  const { User } = await import('../src/models/User.js');
  const { CommunitySettings } = await import('../src/models/CommunitySettings.js');
  const { Reaction } = await import('../src/models/Reaction.js');
  const { Bookmark } = await import('../src/models/Bookmark.js');

  const src = readFileSync(new URL('../src/services/post.service.js', import.meta.url), 'utf8');
  assert.ok(src.includes("prevStatus === 'draft' && post.status === 'published'"));
  assert.ok(src.includes("emitToFeedAudience(post, 'feed:new-post'"));

  const post = mkPost({
    status: 'draft', mediaIds: [],
    bookMeta: { title: 'Book', bookAuthor: 'Writer', rating: 5 },
  });
  const incs = [];
  await withStubs([
    [Post, 'findOne', async () => post],
    [User, 'updateOne', async (filter, update) => { incs.push(update); return {}; }],
    [CommunitySettings, 'findOne', () => chain({ postingEnabled: true })],
    [Reaction, 'find', () => chain([])],
    [Reaction, 'countDocuments', async () => 0],
    [Bookmark, 'find', () => chain([])],
  ], async () => {
    const updated = await postService.updatePost(POST_ID, viewer, {
      status: 'published', bookMeta: null,
    });
    assert.equal(updated.status, 'published');
    assert.equal(updated.bookMeta, null); // explicit clear, not omitted
    assert.deepEqual(incs, [{ $inc: { 'stats.postsCount': 1 } }]);
  });
});

test('polish: listByAuthor postAuthor lookup; cursor skips total count', async () => {
  const { commentService } = await import('../src/services/comment.service.js');
  const { Comment } = await import('../src/models/Comment.js');
  const { CommentReaction } = await import('../src/models/CommentReaction.js');
  const { Follow } = await import('../src/models/Follow.js');
  const { User } = await import('../src/models/User.js');
  const { UserBlock } = await import('../src/models/UserBlock.js');
  const { CommunityGroup } = await import('../src/models/CommunityGroup.js');
  const { CommunityGroupMember } = await import('../src/models/CommunityGroupMember.js');
  const { encodeCursor } = await import('../src/utils/cursor.js');

  const postAuthor = { _id: OTHER, fullName: 'Other Person', username: 'other', avatarUrl: 'o' };
  const row = {
    _id: COMMENT_ID, content: 'nice', mentions: [], depth: 0, parentCommentId: null,
    postId: POST_ID, reactionCount: 0, replyCount: 0, editedAt: null,
    createdAt: new Date(Date.UTC(2026, 11, 28)), updatedAt: new Date(),
    postAuthorId: OTHER, postAuthor, postContent: 'post body', postCategory: 'books',
    postType: 'general', postVisibility: 'public', postStatus: 'published',
    postCreatedAt: new Date(),
  };
  let pipeline = null;
  const cursor = encodeCursor([new Date(Date.UTC(2026, 11, 29)).toISOString(), COMMENT_ID]);
  await withStubs([
    [User, 'findOne', () => chain({ _id: AUTHOR, fullName: 'Author', username: 'author', avatarUrl: 'a', status: 'active' })],
    [User, 'find', () => chain([])],
    [UserBlock, 'exists', async () => null],
    [UserBlock, 'find', () => chain([])],
    [Follow, 'find', () => chain([])],
    [CommunityGroup, 'find', () => chain([])],
    [CommunityGroupMember, 'find', () => chain([])],
    [Comment, 'aggregate', async (p) => { pipeline = p; return [{ items: [row] }]; }],
    [CommentReaction, 'find', () => chain([])],
  ], async () => {
    const result = await commentService.listByAuthor(AUTHOR, { viewer, limit: 10, cursor });
    assert.equal(result.total, null); // no $count in cursor mode
    assert.equal(result.items[0].post.author.fullName, 'Other Person');
    assert.equal(result.items[0].post.authorId.username, 'other');
    assert.equal(result.items[0].postAuthor, undefined); // folded into post
    const facet = pipeline[pipeline.length - 1].$facet;
    assert.equal(facet.total, undefined);
    const lookup = facet.items.find((s) => s.$lookup?.from === 'users');
    assert.equal(lookup.$lookup.localField, 'post.authorId');
  });
});

test('polish: frontend mergePatchedPost respects undefined vs cleared', () => {
  const store = readFileSync(
    new URL('../../frontend/src/store/useFeedStore.js', import.meta.url), 'utf8');
  assert.ok(store.includes('patched.media !== undefined ? patched.media : local.media'));
  assert.ok(store.includes('patched.bookMeta !== undefined ? patched.bookMeta : local.bookMeta'));
  const api = readFileSync(
    new URL('../../frontend/src/services/api.js', import.meta.url), 'utf8');
  assert.ok(api.includes('post.bookMeta === null'));
});
