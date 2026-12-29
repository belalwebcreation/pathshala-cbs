import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import bcrypt from 'bcryptjs';
import { setTestEnv, startTestServer } from './helpers.js';

setTestEnv();

/**
 * Search block/banned filters, challenge participation merge +
 * validation + duplicate-join race, and auth lifecycle
 * (forgot/reset/change password, account deletion).
 * No-DB: models monkey-patched with an in-memory matcher.
 */
const VIEWER = '507f1f77bcf86cd799439011';
const BLOCKED = '507f1f77bcf86cd799439012';
const BANNED = '507f1f77bcf86cd799439013';
const NORMAL = '507f1f77bcf86cd799439014';
const CHALLENGE = '507f1f77bcf86cd799439020';

const { User } = await import('../src/models/User.js');
const { UserBlock } = await import('../src/models/UserBlock.js');
const { Follow } = await import('../src/models/Follow.js');
const { Post } = await import('../src/models/Post.js');
const { BookReview } = await import('../src/models/BookReview.js');
const { DiscussionCategory } = await import('../src/models/DiscussionCategory.js');
const { CommunityGroup } = await import('../src/models/CommunityGroup.js');
const { CommunityGroupMember } = await import('../src/models/CommunityGroupMember.js');
const { CommunityChallenge } = await import('../src/models/CommunityChallenge.js');
const { ChallengeParticipation } = await import('../src/models/ChallengeParticipation.js');
const { authService } = await import('../src/services/auth.service.js');
const { userRepository } = await import('../src/repositories/user.repository.js');
const { sessionRepository } = await import('../src/repositories/session.repository.js');
const { __setTransporterForTests, isMailConfigured } = await import(
  '../src/integrations/mail/mailer.js'
);
const { signAccessToken } = await import('../src/services/token.service.js');
const {
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  deleteAccountSchema,
} = await import('../src/validators/auth.validator.js');

function matches(doc, query) {
  return Object.entries(query || {}).every(([key, cond]) => {
    if (key === '$or') return cond.some((sub) => matches(doc, sub));
    if (key === '$and') return cond.every((sub) => matches(doc, sub));
    const value = doc[key];
    if (cond && typeof cond === 'object' && !(cond instanceof RegExp) && !(cond instanceof Date)) {
      if ('$nin' in cond) return !cond.$nin.map(String).includes(String(value));
      if ('$in' in cond) return cond.$in.map(String).includes(String(value));
      if ('$gt' in cond) return value > cond.$gt;
      if ('$text' in cond) return false; // force regex fallback in search
      return true;
    }
    if (cond instanceof RegExp) return typeof value === 'string' && cond.test(value);
    if (cond === null) return value == null;
    return String(value) === String(cond);
  });
}

function queryOf(rows) {
  const q = {
    select: () => q,
    populate: () => q,
    sort: () => q,
    skip: () => q,
    limit: () => q,
    lean: async () => rows,
    then: (resolve, reject) => Promise.resolve(rows).then(resolve, reject),
  };
  return q;
}
const findIn = (rows) => (filter = {}) => queryOf(rows.filter((r) => matches(r, filter)));
const findOneIn = (rows) => (filter = {}) => {
  const row = rows.find((r) => matches(r, filter)) || null;
  const q = {
    select: () => q,
    lean: async () => row,
    then: (resolve, reject) => Promise.resolve(row).then(resolve, reject),
  };
  return q;
};

let users;
let server;
const authHeaders = () => ({
  Authorization: `Bearer ${signAccessToken({ _id: VIEWER, role: 'member', username: 'viewer' })}`,
});

before(async () => {
  users = [
    { _id: VIEWER, fullName: 'Viewer Reader', username: 'viewer', status: 'active', role: 'member', deletedAt: null },
    { _id: BLOCKED, fullName: 'Blocked Reader', username: 'blockedreader', status: 'active', role: 'member', deletedAt: null },
    { _id: BANNED, fullName: 'Banned Reader', username: 'bannedreader', status: 'banned', role: 'member', deletedAt: null },
    { _id: NORMAL, fullName: 'Normal Reader', username: 'normalreader', status: 'active', role: 'member', deletedAt: null },
  ];
  User.find = findIn(users);
  User.findOne = findOneIn(users);
  UserBlock.find = findIn([{ blockerId: VIEWER, blockedId: BLOCKED }]);
  Follow.find = findIn([]);
  Post.find = findIn([]);
  CommunityGroup.find = findIn([]);
  CommunityGroupMember.find = findIn([]);
  BookReview.find = findIn([
    { _id: 'r1', bookTitle: 'Reader Tales', bookAuthor: 'A', authorId: BLOCKED, deletedAt: null },
    { _id: 'r2', bookTitle: 'Reader Tales 2', bookAuthor: 'B', authorId: BANNED, deletedAt: null },
    { _id: 'r3', bookTitle: 'Reader Tales 3', bookAuthor: 'C', authorId: NORMAL, deletedAt: null },
  ]);
  DiscussionCategory.find = findIn([]);
  server = await startTestServer();
});
after(async () => {
  __setTransporterForTests(null);
  await server.close();
});

test('search hides blocked members and blocked/banned review authors', async () => {
  const res = await fetch(`${server.baseUrl}/api/v1/search?q=reader`, {
    headers: authHeaders(),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  const memberIds = body.members.map((m) => String(m._id));
  assert.ok(!memberIds.includes(BLOCKED), 'blocked member must not surface');
  assert.ok(memberIds.includes(NORMAL));
  const reviewIds = body.reviews.map((r) => r._id);
  assert.deepEqual(reviewIds, ['r3']);
});

test('challenges list merges viewer joined/progress', async () => {
  CommunityChallenge.find = findIn([
    { _id: CHALLENGE, titleEn: 'May', target: 5, isActive: true, participantsCount: 3 },
  ]);
  ChallengeParticipation.find = findIn([
    { challengeId: CHALLENGE, userId: VIEWER, progress: 2, completedAt: null },
  ]);
  const res = await fetch(`${server.baseUrl}/api/v1/challenges`, {
    headers: authHeaders(),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.items[0].joined, true);
  assert.equal(body.items[0].progress, 2);
});

test('challenge join validates id and duplicate-join race resolves joined', async () => {
  const bad = await fetch(`${server.baseUrl}/api/v1/challenges/not-an-id/join`, {
    method: 'POST',
    headers: authHeaders(),
  });
  assert.equal(bad.status, 400);

  CommunityChallenge.findOne = findOneIn([
    { _id: CHALLENGE, isActive: true, participantsCount: 3 },
  ]);
  ChallengeParticipation.findOneAndDelete = async () => null;
  ChallengeParticipation.create = async () => {
    const err = new Error('duplicate');
    err.code = 11000;
    throw err;
  };
  ChallengeParticipation.findOne = findOneIn([
    { challengeId: CHALLENGE, userId: VIEWER, progress: 4, completedAt: null },
  ]);
  const res = await fetch(`${server.baseUrl}/api/v1/challenges/${CHALLENGE}/join`, {
    method: 'POST',
    headers: authHeaders(),
  });
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.joined, true);
  assert.equal(body.progress, 4);
});

test('auth lifecycle validators', () => {
  assert.equal(forgotPasswordSchema.safeParse({ email: 'a@b.com' }).success, true);
  assert.equal(resetPasswordSchema.safeParse({ token: 'x'.repeat(30), password: 'pass1234' }).success, true);
  assert.equal(resetPasswordSchema.safeParse({ token: 'x'.repeat(30), password: 'weak' }).success, false);
  assert.equal(
    changePasswordSchema.safeParse({ currentPassword: 'old12345', newPassword: 'new12345' }).success,
    true
  );
  assert.equal(deleteAccountSchema.safeParse({ confirm: 'DELETE' }).success, true);
  assert.equal(deleteAccountSchema.safeParse({ confirm: 'delete' }).success, false);
});

test('forgot/reset password: hashed single-use token, sessions revoked', async () => {
  assert.equal(isMailConfigured(), false, 'SMTP not configured in tests');
  const sent = [];
  __setTransporterForTests({
    sendMail: async (mail) => {
      sent.push(mail);
      return {};
    },
  });
  const account = {
    _id: NORMAL,
    email: 'normal@example.com',
    passwordHash: await bcrypt.hash('oldpass123', 4),
    hasRealEmail: true,
    status: 'active',
    role: 'member',
    deletedAt: null,
  };
  userRepository.findByEmailForLogin = async () => account;
  let storedHash = '';
  User.updateOne = async (_filter, update) => {
    storedHash = update.$set.passwordResetTokenHash;
    account.passwordResetTokenHash = storedHash;
    account.passwordResetExpiresAt = update.$set.passwordResetExpiresAt;
    return { modifiedCount: 1 };
  };

  // Unknown email: same accepted shape, no mail.
  userRepository.findByEmailForLogin = async () => null;
  const unknown = await authService.requestPasswordReset({ email: 'ghost@example.com' });
  assert.equal(unknown.accepted, true);
  assert.equal(sent.length, 0);

  userRepository.findByEmailForLogin = async () => account;
  const result = await authService.requestPasswordReset({ email: account.email });
  assert.equal(result.accepted, true);
  assert.equal(sent.length, 1);
  const token = new URL(sent[0].text.match(/https?:\/\/\S+/)[0]).searchParams.get('token');
  assert.ok(token.length >= 40);
  assert.notEqual(storedHash, token, 'only the hash is stored');

  let revoked = 0;
  sessionRepository.revokeAllForUser = async () => {
    revoked += 1;
    return { modifiedCount: 1 };
  };
  User.findOne = findOneIn([account]);
  let claimed = false;
  User.findOneAndUpdate = (filter, update) => {
    const ok = !claimed && filter.passwordResetTokenHash === account.passwordResetTokenHash;
    claimed = true;
    if (ok) account.passwordHash = update.$set.passwordHash;
    const q = { lean: async () => (ok ? account : null) };
    return q;
  };
  await authService.resetPassword({ token, password: 'newpass123' });
  assert.equal(revoked, 1);
  assert.ok(await bcrypt.compare('newpass123', account.passwordHash));
  await assert.rejects(
    () => authService.resetPassword({ token, password: 'another123' }),
    /invalid or has expired/
  );
  __setTransporterForTests(null);
});

test('change password proves current and rejects reuse', async () => {
  const account = {
    _id: NORMAL,
    passwordHash: await bcrypt.hash('current123', 4),
    role: 'member',
    deletedAt: null,
  };
  User.findOne = findOneIn([account]);
  User.updateOne = async (_f, update) => {
    account.passwordHash = update.$set.passwordHash;
    return { modifiedCount: 1 };
  };
  sessionRepository.revokeAllForUser = async () => ({ modifiedCount: 2 });
  await assert.rejects(
    () => authService.changePassword(NORMAL, { currentPassword: 'wrong123', newPassword: 'next12345' }),
    /incorrect/
  );
  await assert.rejects(
    () => authService.changePassword(NORMAL, { currentPassword: 'current123', newPassword: 'current123' }),
    /different/
  );
  const ok = await authService.changePassword(NORMAL, {
    currentPassword: 'current123',
    newPassword: 'next12345',
  });
  assert.equal(ok.changed, true);
});

test('delete account: password proof, anonymize, cleanup calls', async () => {
  const account = {
    _id: NORMAL,
    passwordHash: await bcrypt.hash('delete123', 4),
    role: 'member',
    deletedAt: null,
    avatarPublicId: '',
    coverPublicId: '',
  };
  User.findOne = findOneIn([account]);
  let finalUpdate = null;
  User.updateOne = async (_f, update) => {
    finalUpdate = update;
    return { modifiedCount: 1 };
  };
  sessionRepository.revokeAllForUser = async () => ({ modifiedCount: 1 });

  const { Post: PostModel } = await import('../src/models/Post.js');
  const { ChallengeParticipation: CP } = await import(
    '../src/models/ChallengeParticipation.js'
  );
  const { PostMedia } = await import('../src/models/PostMedia.js');
  CP.find = () => queryOf([]);
  PostMedia.find = () => queryOf([]);
  let postsSoftDeleted = false;
  PostModel.updateMany = async () => {
    postsSoftDeleted = true;
    return { modifiedCount: 1 };
  };
  for (const name of [
    'Comment', 'BookReview', 'Message', 'Follow', 'UserBlock', 'Bookmark',
    'Reaction', 'CommentReaction', 'Notification', 'NotificationPreference',
    'ReadingList', 'ReadingListItem', 'ConversationParticipant',
    'ConnectedStorageAccount',
  ]) {
    const mod = await import(`../src/models/${name}.js`);
    const model = Object.values(mod).find((v) => v && typeof v === 'function');
    if (model) {
      model.updateMany = async () => ({ modifiedCount: 0 });
      model.deleteMany = async () => ({ deletedCount: 0 });
    }
  }
  CP.deleteMany = async () => ({ deletedCount: 0 });
  PostMedia.deleteMany = async () => ({ deletedCount: 0 });
  // Relational cleanup lookups (transfers/counters/review covers).
  for (const name of [
    'BookReview', 'Follow', 'Comment', 'Reaction', 'CommentReaction',
    'CommunityGroupMember', 'ConversationParticipant',
  ]) {
    const mod = await import(`../src/models/${name}.js`);
    const model = Object.values(mod).find((v) => v && typeof v === 'function');
    if (model) {
      model.find = () => queryOf([]);
      model.findOne = () => queryOf(null);
      model.updateOne = async () => ({ modifiedCount: 1 });
      model.deleteOne = async () => ({ deletedCount: 1 });
      model.deleteMany = async () => ({ deletedCount: 0 });
      model.countDocuments = async () => 0;
    }
  }
  PostModel.find = () => queryOf([]);
  PostModel.updateOne = async () => ({ modifiedCount: 1 });

  await assert.rejects(
    () => authService.deleteOwnAccount(NORMAL, { password: 'wrong123' }),
    /incorrect/
  );
  const result = await authService.deleteOwnAccount(NORMAL, { password: 'delete123' });
  assert.equal(result.deleted, true);
  assert.equal(postsSoftDeleted, true);
  assert.ok(finalUpdate.$set.deletedAt instanceof Date);
  assert.equal(finalUpdate.$set.fullName, 'Deleted member');
  // Real email is freed/anonymized so it can register again.
  assert.equal(finalUpdate.$set.email, `deleted_${NORMAL}@deleted.invalid`);
  assert.equal(finalUpdate.$set.hasRealEmail, false);
  assert.ok('passwordHash' in finalUpdate.$unset);
});
