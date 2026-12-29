import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv();

/**
 * Review fixes: community-group cover IDOR guard + upload, reading
 * partners (ApiError/pagination/tabs/shared books), account-deletion
 * relational cleanup, admin community-groups list, Zod v4 error.
 * No-DB: models monkey-patched per test and restored afterwards.
 */
const A = '507f1f77bcf86cd799439011';
const B = '507f1f77bcf86cd799439012';
const C = '507f1f77bcf86cd799439013';
const D = '507f1f77bcf86cd799439014';
const G1 = '507f1f77bcf86cd799439021';
const G2 = '507f1f77bcf86cd799439022';

const { User } = await import('../src/models/User.js');
const { UserBlock } = await import('../src/models/UserBlock.js');
const { Follow } = await import('../src/models/Follow.js');
const { Post } = await import('../src/models/Post.js');
const { Comment } = await import('../src/models/Comment.js');
const { Reaction } = await import('../src/models/Reaction.js');
const { CommentReaction } = await import('../src/models/CommentReaction.js');
const { BookReview } = await import('../src/models/BookReview.js');
const { ReadingListItem } = await import('../src/models/ReadingListItem.js');
const { CommunityGroup } = await import('../src/models/CommunityGroup.js');
const { CommunityGroupMember } = await import('../src/models/CommunityGroupMember.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { ConversationParticipant } = await import('../src/models/ConversationParticipant.js');
const { cloudinaryProvider } = await import(
  '../src/integrations/storage/CloudinaryStorageProvider.js'
);
const {
  assertValidCommunityGroupCover,
  communityGroupService,
  isCommunityGroupCoverPublicId,
  softDeleteGroup,
} = await import('../src/services/communityGroup.service.js');
const { userService } = await import('../src/services/user.service.js');
const { cleanupDeletedAccountRelations } = await import('../src/services/auth.service.js');
const { adminService } = await import('../src/services/admin.service.js');
const { createCommunityGroupSchema, updateCommunityGroupSchema } = await import(
  '../src/validators/communityGroup.validator.js'
);
const { registerSchema } = await import('../src/validators/auth.validator.js');
const { readingPartnersQuerySchema } = await import('../src/validators/social.validator.js');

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

/** Patch [model, method, fn] triples; returns a restore function. */
function patchAll(triples) {
  const originals = triples.map(([obj, method]) => [obj, method, obj[method]]);
  for (const [obj, method, fn] of triples) obj[method] = fn;
  return () => {
    for (const [obj, method, fn] of originals) obj[method] = fn;
  };
}

test('cover publicId IDOR guard: prefix + URL containment', () => {
  const good = 'pathshala-cbs/community-groups/abc/cover1';
  assert.equal(isCommunityGroupCoverPublicId(good), true);
  assert.equal(
    assertValidCommunityGroupCover(`https://res.cloudinary.com/x/image/upload/v1/${good}.jpg`, good),
    good
  );
  assert.equal(assertValidCommunityGroupCover('https://example.com/x.jpg', ''), '');
  // Another member's profile image registered as a group cover.
  assert.throws(
    () =>
      assertValidCommunityGroupCover(
        `https://res.cloudinary.com/x/image/upload/v1/pathshala-cbs/profiles/${B}/avatar.jpg`,
        `pathshala-cbs/profiles/${B}/avatar`
      ),
    (err) => err.statusCode === 400 && err.code === 'INVALID_COVER_PUBLIC_ID'
  );
  // Right prefix but the URL does not contain the id.
  assert.throws(
    () => assertValidCommunityGroupCover('https://example.com/other.jpg', good),
    (err) => err.code === 'INVALID_COVER_PUBLIC_ID'
  );
  // Validators enforce the same at the edge.
  assert.equal(
    createCommunityGroupSchema.safeParse({
      name: 'Book Club',
      coverUrl: 'https://example.com/x.jpg',
      coverPublicId: `pathshala-cbs/posts/${B}/photo`,
    }).success,
    false
  );
  assert.equal(
    createCommunityGroupSchema.safeParse({
      name: 'Book Club',
      coverUrl: `https://res.cloudinary.com/x/image/upload/v1/${good}.jpg`,
      coverPublicId: good,
    }).success,
    true
  );
  assert.equal(
    updateCommunityGroupSchema.safeParse({ coverPublicId: 'pathshala-cbs/reviews/x' }).success,
    false
  );
});

test('coverPublicId/avatarPublicId are select:false', () => {
  assert.equal(CommunityGroup.schema.path('coverPublicId').options.select, false);
  assert.equal(Conversation.schema.path('avatarPublicId').options.select, false);
});

test('createGroup rejects a foreign cover id before any DB write', async () => {
  await assert.rejects(
    () =>
      communityGroupService.createGroup(
        { id: A, role: 'member' },
        {
          name: 'Book Club',
          coverUrl: `https://res.cloudinary.com/x/image/upload/v1/pathshala-cbs/profiles/${B}/avatar.jpg`,
          coverPublicId: `pathshala-cbs/profiles/${B}/avatar`,
        }
      ),
    (err) => err.code === 'INVALID_COVER_PUBLIC_ID'
  );
});

test('uploadGroupCover: admin only, guarded old-cover delete, no publicId leak', async () => {
  const group = {
    _id: G1,
    name: 'Book Club',
    slug: 'book-club',
    owner: A,
    createdBy: A,
    coverUrl: 'https://res.cloudinary.com/x/image/upload/v1/pathshala-cbs/community-groups/old.jpg',
    coverPublicId: 'pathshala-cbs/community-groups/old',
    privacy: 'public',
    memberCount: 2,
    deletedAt: null,
  };
  const deleted = [];
  let membership = { group: G1, user: B, role: 'member', status: 'active' };
  const restore = patchAll([
    [CommunityGroup, 'findOne', () => chain(group)],
    [CommunityGroupMember, 'findOne', () => chain(membership)],
    [
      CommunityGroup,
      'findOneAndUpdate',
      (_filter, update) =>
        chain({ ...group, coverUrl: update.$set.coverUrl, coverPublicId: update.$set.coverPublicId }),
    ],
    [cloudinaryProvider, 'isConfigured', () => true],
    [
      cloudinaryProvider,
      'uploadFile',
      async ({ folder }) => ({
        url: `https://res.cloudinary.com/x/image/upload/v1/${folder}/new.jpg`,
        publicId: `${folder}/new`,
      }),
    ],
    [
      cloudinaryProvider,
      'deleteFile',
      async ({ publicId }) => {
        deleted.push(publicId);
        return { deleted: true };
      },
    ],
  ]);
  try {
    await assert.rejects(
      () =>
        communityGroupService.uploadGroupCover({ id: B, role: 'member' }, 'book-club', {
          buffer: Buffer.from('img'),
        }),
      (err) => err.statusCode === 403
    );
    membership = { group: G1, user: A, role: 'owner', status: 'active' };
    const result = await communityGroupService.uploadGroupCover(
      { id: A, role: 'member' },
      'book-club',
      { buffer: Buffer.from('img') }
    );
    assert.match(result.coverUrl, /community-groups\//);
    assert.equal('coverPublicId' in result.group, false);
    assert.deepEqual(deleted, ['pathshala-cbs/community-groups/old']);
  } finally {
    restore();
  }
});

test('softDeleteGroup floors postsCount via adjustUserStat and guards cover delete', async () => {
  const userUpdates = [];
  const deleted = [];
  const restore = patchAll([
    [Post, 'aggregate', async () => [{ _id: B, count: 3 }]],
    [Post, 'updateMany', async () => ({ modifiedCount: 3 })],
    [CommunityGroup, 'updateOne', async () => ({ modifiedCount: 1 })],
    [
      User,
      'updateOne',
      async (filter, update) => {
        userUpdates.push({ filter, update });
        return { modifiedCount: 1 };
      },
    ],
    [
      cloudinaryProvider,
      'deleteFile',
      async ({ publicId }) => {
        deleted.push(publicId);
        return { deleted: true };
      },
    ],
  ]);
  try {
    // Foreign cover id (legacy IDOR row) must never reach Cloudinary.
    await softDeleteGroup({ _id: G1, coverPublicId: `pathshala-cbs/profiles/${B}/avatar` });
    assert.deepEqual(deleted, []);
    await softDeleteGroup({ _id: G1, coverPublicId: 'pathshala-cbs/community-groups/g1/cover' });
    assert.deepEqual(deleted, ['pathshala-cbs/community-groups/g1/cover']);
    // Guarded decrement: filter requires the counter to cover the amount.
    assert.equal(userUpdates[0].filter['stats.postsCount'].$gte, 3);
    assert.equal(userUpdates[0].update.$inc['stats.postsCount'], -3);
  } finally {
    restore();
  }
});

test('reading partners: ApiError shape for missing/deleted viewer', async () => {
  const restore = patchAll([[User, 'findById', () => chain(null)]]);
  try {
    await assert.rejects(
      () => userService.listReadingPartners(A),
      (err) =>
        err.statusCode === 404 && err.code === 'USER_NOT_FOUND' && err.message === 'User not found'
    );
  } finally {
    restore();
  }
  const restore2 = patchAll([
    [User, 'findById', () => chain({ _id: A, deletedAt: new Date(), interests: [], favoriteGenres: [] })],
  ]);
  try {
    await assert.rejects(
      () => userService.listReadingPartners(A),
      (err) => err.code === 'USER_NOT_FOUND'
    );
  } finally {
    restore2();
  }
});

test('reading partners: shared-book boost, tabs, filters, pagination, limit clamp', async () => {
  const me = { _id: A, interests: ['poetry'], favoriteGenres: ['novel'], location: 'Rajshahi', deletedAt: null };
  const candidate = (id, username, extra = {}) => ({
    _id: id,
    fullName: username,
    username,
    location: 'Rajshahi',
    interests: [],
    favoriteGenres: [],
    privacy: { showLocation: true, showReadingLists: true },
    stats: { followersCount: 0 },
    ...extra,
  });
  const candidates = [
    candidate(B, 'bee', { favoriteGenres: ['novel'] }), // genre: 3
    candidate(C, 'cee'), // shared book: 5 -> ranks first
    candidate(D, 'dee', { interests: ['poetry'], location: 'Dhaka' }), // interest: 2
  ];
  const restore = patchAll([
    [User, 'findById', () => chain(me)],
    [User, 'find', () => chain(candidates)],
    [UserBlock, 'find', () => chain([])],
    [
      Follow,
      'find',
      () =>
        chain([
          { followerId: B, followingId: A }, // B follows me, not followed back
          { followerId: C, followingId: A },
          { followerId: A, followingId: C }, // C mutual
        ]),
    ],
    [
      ReadingListItem,
      'find',
      (filter) =>
        chain(
          filter.ownerId === A
            ? [{ title: 'Pather Panchali', author: 'Bibhutibhushan' }]
            : [{ ownerId: C, title: 'Pather Panchali', author: 'Bibhutibhushan' }]
        ),
    ],
    [BookReview, 'find', () => chain([])],
  ]);
  try {
    const all = await userService.listReadingPartners(A, { limit: 999 });
    assert.equal(all.meta.limit, 50); // clamped
    assert.deepEqual(
      all.items.map((u) => u.username),
      ['cee', 'bee', 'dee']
    );
    assert.equal(all.items[0].sharedBookCount, 1);
    assert.equal(all.data, all.items);
    assert.equal(all.meta.total, 3);
    assert.equal(all.meta.hasMore, false);
    assert.equal(all.myLocation, 'Rajshahi');
    assert.deepEqual(all.items[0].sharedBooks, ['Pather Panchali']);

    const page1 = await userService.listReadingPartners(A, { limit: 2, page: 1 });
    assert.equal(page1.items.length, 2);
    assert.equal(page1.meta.hasMore, true);
    const page2 = await userService.listReadingPartners(A, { limit: 2, page: 2 });
    assert.deepEqual(page2.items.map((u) => u.username), ['dee']);

    const followsYou = await userService.listReadingPartners(A, { tab: 'followsYou' });
    assert.deepEqual(followsYou.items.map((u) => u.username), ['bee']);
    const matched = await userService.listReadingPartners(A, { tab: 'matched' });
    assert.deepEqual(matched.items.map((u) => u.username), ['cee']);
    const byGenre = await userService.listReadingPartners(A, { genre: 'Novel' });
    assert.deepEqual(byGenre.items.map((u) => u.username), ['bee']);
    const byLocation = await userService.listReadingPartners(A, { location: 'dhaka' });
    assert.deepEqual(byLocation.items.map((u) => u.username), ['dee']);

    await assert.rejects(
      () => userService.listReadingPartners(A, { tab: 'nope' }),
      (err) => err.code === 'INVALID_TAB'
    );
    // Query validator bounds limit/page and tab values.
    assert.equal(readingPartnersQuerySchema.safeParse({ limit: '500' }).success, false);
    assert.equal(readingPartnersQuerySchema.safeParse({ limit: '10', tab: 'matched' }).success, true);
  } finally {
    restore();
  }
});

test('account deletion cleanup: transfers, counters, review covers', async () => {
  const calls = { user: [], post: [], comment: [], groupMember: [], group: [], participant: [] };
  const record = (bucket) => async (filter, update) => {
    calls[bucket].push({ filter, update });
    return { modifiedCount: 1, deletedCount: 1 };
  };
  const groups = {
    [G1]: { _id: G1, owner: A, memberCount: 3, coverPublicId: '', deletedAt: null },
    [G2]: {
      _id: G2,
      owner: A,
      memberCount: 1,
      coverPublicId: 'pathshala-cbs/community-groups/g2/cover',
      deletedAt: null,
    },
  };
  const restore = patchAll([
    [
      BookReview,
      'find',
      () =>
        chain([
          { _id: 'r1', coverPublicId: 'pathshala-cbs/reviews/cover1' },
          { _id: 'r2', coverPublicId: `pathshala-cbs/profiles/${B}/avatar` },
        ]),
    ],
    [
      Follow,
      'find',
      () =>
        chain([
          { followerId: A, followingId: B },
          { followerId: C, followingId: A },
        ]),
    ],
    [
      Post,
      'find',
      (filter) => {
        if (filter.authorId) return chain([{ _id: 'p1', status: 'published' }]);
        if (filter.groupId) return chain([{ authorId: A }]);
        return chain([{ _id: 'p2', authorId: B, status: 'published', deletedAt: null }]);
      },
    ],
    [Post, 'updateOne', record('post')],
    [Post, 'updateMany', record('post')],
    [
      Comment,
      'find',
      (filter) =>
        chain(
          filter.authorId
            ? [{ _id: 'c1', postId: 'p2', parentCommentId: null }]
            : [{ _id: 'c2', authorId: C, deletedAt: null }]
        ),
    ],
    [Comment, 'updateOne', record('comment')],
    [
      Reaction,
      'find',
      (filter) =>
        chain(
          filter.userId
            ? [{ postId: 'p2', type: 'love' }]
            : [{ postId: 'p1', userId: D }]
        ),
    ],
    [
      CommentReaction,
      'find',
      (filter) =>
        chain(filter.userId ? [{ commentId: 'c2' }] : [{ commentId: 'c1', userId: D }]),
    ],
    [
      CommunityGroupMember,
      'find',
      (filter) =>
        chain(
          filter.user === A
            ? [
                { _id: 'm1', group: G1, user: A, role: 'owner', status: 'active' },
                { _id: 'm2', group: G2, user: A, role: 'owner', status: 'active' },
              ]
            : filter.group === G2
              ? []
              : [
                { _id: 'm3', group: G1, user: C, role: 'member', status: 'active', joinedAt: 1 },
                { _id: 'm4', group: G1, user: B, role: 'admin', status: 'active', joinedAt: 2 },
              ]
        ),
    ],
    [CommunityGroupMember, 'updateOne', record('groupMember')],
    [CommunityGroupMember, 'deleteOne', record('groupMember')],
    [CommunityGroupMember, 'deleteMany', record('groupMember')],
    [CommunityGroupMember, 'countDocuments', async () => 2],
    [CommunityGroup, 'findOne', (filter) => chain(groups[filter._id] || null)],
    [CommunityGroup, 'updateOne', record('group')],
    [
      ConversationParticipant,
      'find',
      () => chain([{ _id: 'cp1', conversationId: 'conv1', role: 'admin' }]),
    ],
    [ConversationParticipant, 'countDocuments', async () => 0],
    [
      ConversationParticipant,
      'findOne',
      () => chain({ _id: 'cp2', conversationId: 'conv1', userId: C, role: 'member' }),
    ],
    [ConversationParticipant, 'updateOne', record('participant')],
    [User, 'updateOne', record('user')],
  ]);
  try {
    const result = await cleanupDeletedAccountRelations(A, new Date());
    assert.equal(result.transferredGroups, 1);
    assert.equal(result.deletedGroups, 1);
    assert.equal(result.transferredConversations, 1);
    // Only guarded ids: review cover + soft-deleted group cover.
    assert.deepEqual(result.cloudinaryPublicIds.sort(), [
      'pathshala-cbs/community-groups/g2/cover',
      'pathshala-cbs/reviews/cover1',
    ]);
    // Oldest ADMIN (B) inherits G1, not the older plain member.
    const ownerUpdate = calls.groupMember.find((c) => c.update?.$set?.role === 'owner');
    assert.equal(ownerUpdate.filter._id, 'm4');
    const groupOwner = calls.group.find((c) => c.update?.$set?.owner);
    assert.equal(groupOwner.update.$set.owner, B);
    // G2 soft-deleted, all its memberships removed.
    assert.ok(calls.group.some((c) => c.update?.$set?.deletedAt && c.filter._id === G2));
    assert.ok(calls.groupMember.some((c) => c.filter.group === G2));
    // Conversation admin transferred to oldest remaining participant.
    assert.equal(calls.participant[0].filter._id, 'cp2');
    assert.equal(calls.participant[0].update.$set.role, 'admin');
    // Follow counters: B loses a follower, C loses a following.
    const incFor = (id, field) =>
      calls.user.find(
        (c) => String(c.filter._id) === id && c.update?.$inc?.[`stats.${field}`] !== undefined
      )?.update.$inc[`stats.${field}`];
    assert.equal(incFor(B, 'followersCount'), -1);
    assert.equal(incFor(C, 'followingCount'), -1);
    // reactionsReceived: B (my reaction on their post), C (my comment
    // reaction), and me (reactions on my post + comment = -2).
    assert.equal(incFor(B, 'reactionsReceived'), -1);
    assert.equal(incFor(C, 'reactionsReceived'), -1);
    assert.equal(incFor(A, 'reactionsReceived'), -2);
    // commentCount on B's post drops for my soft-deleted comment;
    // totalReactions/reactionCounts drop for my deleted reaction.
    assert.ok(
      calls.post.some((c) => c.filter._id === 'p2' && c.update?.$inc?.commentCount === -1)
    );
    assert.ok(
      calls.post.some((c) => c.filter._id === 'p2' && c.update?.$inc?.totalReactions === -1)
    );
    assert.ok(
      calls.post.some(
        (c) => c.filter._id === 'p2' && c.update?.$inc?.['reactionCounts.love'] === -1
      )
    );
    assert.ok(
      calls.comment.some((c) => c.filter._id === 'c2' && c.update?.$inc?.reactionCount === -1)
    );
  } finally {
    restore();
  }
});

test('admin community-groups list strips coverPublicId', async () => {
  const restore = patchAll([
    [
      CommunityGroup,
      'find',
      () =>
        chain([
          { _id: G1, name: 'Book Club', slug: 'book-club', coverPublicId: 'secret-id' },
        ]),
    ],
    [CommunityGroup, 'countDocuments', async () => 1],
  ]);
  try {
    const result = await adminService.listCommunityGroups({
      page: 1,
      limit: 20,
      search: '',
      state: 'all',
    });
    assert.equal(result.total, 1);
    assert.equal('coverPublicId' in result.items[0], false);
  } finally {
    restore();
  }
});

test('registerSchema guidelines message survives Zod v4 error option', () => {
  const parsed = registerSchema.safeParse({
    fullName: 'Test Reader',
    email: 'reader@example.com',
    password: 'password1',
    acceptGuidelines: false,
  });
  assert.equal(parsed.success, false);
  assert.ok(
    parsed.error.issues.some((i) => i.message === 'Community guidelines must be accepted')
  );
});

test('updateGroup rejects another group cover id; own-folder id accepted', async () => {
  const group = {
    _id: G1, name: 'Book Club', slug: 'book-club', owner: A, createdBy: A,
    coverUrl: '', coverPublicId: '', privacy: 'public', memberCount: 2, deletedAt: null,
  };
  const restore = patchAll([
    [CommunityGroup, 'findOne', () => chain(group)],
    [CommunityGroupMember, 'findOne', () => chain({ group: G1, user: A, role: 'owner', status: 'active' })],
    [CommunityGroup, 'findOneAndUpdate', (_f, update) => chain({ ...group, ...update.$set })],
    [cloudinaryProvider, 'deleteFile', async () => ({ deleted: true })],
  ]);
  try {
    const foreign = `pathshala-cbs/community-groups/${G2}/cover`;
    await assert.rejects(
      () => communityGroupService.updateGroup({ id: A, role: 'member' }, 'book-club', {
        coverUrl: `https://res.cloudinary.com/x/image/upload/v1/${foreign}.jpg`,
        coverPublicId: foreign,
      }),
      (err) => err.code === 'COVER_UPLOAD_REQUIRED'
    );
    const own = `pathshala-cbs/community-groups/${G1}/cover`;
    const result = await communityGroupService.updateGroup({ id: A, role: 'member' }, 'book-club', {
      coverUrl: `https://res.cloudinary.com/x/image/upload/v1/${own}.jpg`,
      coverPublicId: own,
    });
    assert.match(result.group.coverUrl, /community-groups\//);
    assert.equal('coverPublicId' in result.group, false);
  } finally {
    restore();
  }
});
