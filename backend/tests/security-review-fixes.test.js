import assert from 'node:assert/strict';
import test from 'node:test';
import jwt from 'jsonwebtoken';
import { setTestEnv, startTestServer } from './helpers.js';

setTestEnv();

const A = '507f1f77bcf86cd799439011';
const B = '507f1f77bcf86cd799439012';
const C = '507f1f77bcf86cd799439013';

const { canModerateMember, ROLES } = await import('../src/constants/index.js');
const { storageService } = await import('../src/services/storage.service.js');
const { User } = await import('../src/models/User.js');
const { UserBlock } = await import('../src/models/UserBlock.js');
const { Follow } = await import('../src/models/Follow.js');
const { assertGroupMembersAllowed } = await import(
  '../src/services/messaging.service.js'
);
const { userService } = await import('../src/services/user.service.js');
const { ReadingListItem } = await import('../src/models/ReadingListItem.js');
const { BookReview } = await import('../src/models/BookReview.js');
const { disconnectUserSockets } = await import('../src/sockets/index.js');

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

test('role hierarchy: moderator cannot ban admin, admin cannot ban admin', () => {
  assert.equal(canModerateMember(ROLES.MODERATOR, ROLES.ADMIN), false);
  assert.equal(canModerateMember(ROLES.MODERATOR, ROLES.MODERATOR), false);
  assert.equal(canModerateMember(ROLES.ADMIN, ROLES.ADMIN), false);
  assert.equal(canModerateMember(ROLES.ADMIN, ROLES.MODERATOR), true);
  assert.equal(canModerateMember(ROLES.MODERATOR, ROLES.MEMBER), true);
  assert.equal(canModerateMember(ROLES.SUPER_ADMIN, ROLES.ADMIN), true);
  assert.equal(canModerateMember(ROLES.MEMBER, ROLES.MEMBER), false);
});

test('Drive finalize rejects a state started by a different account', async () => {
  const state = jwt.sign(
    { sub: A, purpose: 'drive_oauth' },
    process.env.JWT_ACCESS_SECRET,
    { expiresIn: '10m' }
  );
  // Victim B is signed in; attacker's state (A) must not attach B's Drive to A.
  await assert.rejects(
    () => storageService.finalizeGoogleConnect({ userId: B, code: 'code', state }),
    (err) => err.statusCode === 403 && err.code === 'DRIVE_OAUTH_USER_MISMATCH'
  );
});

test('Drive callback redirects code+state in fragment, saves nothing', async () => {
  const { baseUrl, close } = await startTestServer();
  try {
    const res = await fetch(
      `${baseUrl}/api/v1/storage/google/callback?code=abc&state=xyz`,
      { redirect: 'manual' }
    );
    assert.equal(res.status, 302);
    assert.equal(
      res.headers.get('location'),
      'http://localhost:5173/settings/storage#drive_code=abc&drive_state=xyz'
    );
  } finally {
    await close();
  }
});

test('group add gate: block and allowMessages are enforced', async () => {
  const users = [
    { _id: B, status: 'active', privacy: { allowMessages: true } },
    { _id: C, status: 'active', privacy: { allowMessages: false } },
  ];
  const origFind = User.find;
  const origExists = UserBlock.exists;
  try {
    User.find = () => chain(users);
    UserBlock.exists = async () => ({ _id: A }); // a block exists
    await assert.rejects(
      () => assertGroupMembersAllowed(A, [B]),
      (err) => err.code === 'USER_BLOCKED'
    );
    UserBlock.exists = async () => null;
    await assert.rejects(
      () => assertGroupMembersAllowed(A, [C]),
      (err) => err.code === 'MESSAGES_NOT_ALLOWED'
    );
    await assertGroupMembersAllowed(A, [B]); // clean invite passes
  } finally {
    User.find = origFind;
    UserBlock.exists = origExists;
  }
});

test('reading partners never leak hidden location or lastSeenAt', async () => {
  const me = { _id: A, interests: ['কবিতা'], favoriteGenres: [] };
  const candidate = {
    _id: B,
    fullName: 'Partner',
    username: 'partner',
    location: 'Rajshahi',
    lastSeenAt: new Date(),
    interests: ['কবিতা'],
    favoriteGenres: [],
    privacy: { showLocation: false, showLastSeen: false, showOnlineStatus: false },
    stats: {},
  };
  const origFindById = User.findById;
  const origFind = User.find;
  const origBlockFind = UserBlock.find;
  const origFollowFind = Follow.find;
  const origItemFind = ReadingListItem.find;
  const origReviewFind = BookReview.find;
  try {
    User.findById = () => chain(me);
    User.find = () => chain([candidate]);
    UserBlock.find = () => chain([]);
    Follow.find = () => chain([]);
    ReadingListItem.find = () => chain([]);
    BookReview.find = () => chain([]);
    const { items } = await userService.listReadingPartners(A);
    assert.equal(items.length, 1);
    assert.equal('location' in items[0], false);
    assert.equal('lastSeenAt' in items[0], false);
    assert.equal(items[0].privacy.showLastSeen, undefined);
  } finally {
    User.findById = origFindById;
    User.find = origFind;
    UserBlock.find = origBlockFind;
    Follow.find = origFollowFind;
    ReadingListItem.find = origItemFind;
    BookReview.find = origReviewFind;
  }
});

test('disconnectUserSockets is a no-op without live sockets', () => {
  assert.equal(disconnectUserSockets(A, 'account_banned'), 0);
});
