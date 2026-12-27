import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv, VALID_OBJECT_ID } from './helpers.js';

setTestEnv();

const {
  createReportSchema,
  announcementCreateSchema,
  announcementUpdateSchema,
  memberRoleSchema,
  memberListQuerySchema,
  categoryCreateSchema,
  communitySettingsUpdateSchema,
  analyticsQuerySchema,
} = await import('../src/validators/admin.validator.js');

test('createReportSchema accepts a valid report and defaults details', () => {
  const parsed = createReportSchema.parse({
    targetType: 'post',
    targetId: VALID_OBJECT_ID,
    reason: 'spam',
  });
  assert.equal(parsed.details, '');
});

test('createReportSchema rejects bad target type, reason, and id', () => {
  const base = { targetType: 'post', targetId: VALID_OBJECT_ID, reason: 'spam' };
  assert.equal(createReportSchema.safeParse({ ...base, targetType: 'group' }).success, false);
  assert.equal(createReportSchema.safeParse({ ...base, reason: 'dislike' }).success, false);
  assert.equal(createReportSchema.safeParse({ ...base, targetId: 'not-an-id' }).success, false);
  assert.equal(
    createReportSchema.safeParse({ ...base, details: 'x'.repeat(1001) }).success,
    false
  );
});

test('announcementCreateSchema defaults to draft and accepts published', () => {
  const draft = announcementCreateSchema.parse({ titleBn: 'ঘোষণা', bodyBn: 'বিস্তারিত' });
  assert.equal(draft.status, 'draft');
  assert.equal(draft.isPinned, false);
  assert.equal(draft.scheduledAt, null);

  const published = announcementCreateSchema.parse({
    titleBn: 'ঘোষণা',
    bodyBn: 'বিস্তারিত',
    status: 'published',
    isPinned: true,
  });
  assert.equal(published.status, 'published');
});

test('scheduled announcements require scheduledAt', () => {
  const base = { titleBn: 'ঘোষণা', bodyBn: 'বিস্তারিত', status: 'scheduled' };
  assert.equal(announcementCreateSchema.safeParse(base).success, false);
  const ok = announcementCreateSchema.safeParse({
    ...base,
    scheduledAt: '2027-01-01T10:00:00.000Z',
  });
  assert.equal(ok.success, true);
  assert.ok(ok.data.scheduledAt instanceof Date);
});

test('announcement schemas reject empty title/body and empty updates', () => {
  assert.equal(
    announcementCreateSchema.safeParse({ titleBn: '', bodyBn: 'x' }).success,
    false
  );
  assert.equal(announcementUpdateSchema.safeParse({}).success, false);
  assert.equal(
    announcementUpdateSchema.safeParse({ isPinned: true }).success,
    true
  );
});

test('memberRoleSchema only accepts the 6 known roles', () => {
  assert.equal(memberRoleSchema.safeParse({ role: 'moderator' }).success, true);
  assert.equal(memberRoleSchema.safeParse({ role: 'owner' }).success, false);
  assert.equal(memberRoleSchema.safeParse({}).success, false);
});

test('memberListQuerySchema coerces pagination and bounds the limit', () => {
  const parsed = memberListQuerySchema.parse({ page: '2', limit: '50' });
  assert.equal(parsed.page, 2);
  assert.equal(parsed.limit, 50);
  assert.equal(memberListQuerySchema.safeParse({ limit: '101' }).success, false);
  assert.equal(memberListQuerySchema.safeParse({ status: 'deleted' }).success, false);
  assert.equal(memberListQuerySchema.safeParse({ role: 'admin' }).success, true);
});

test('categoryCreateSchema enforces slug format and lowercases it', () => {
  const parsed = categoryCreateSchema.parse({
    slug: 'Book-Review',
    nameBn: 'বই আলোচনা',
    nameEn: 'Book Review',
  });
  assert.equal(parsed.slug, 'book-review');
  assert.equal(
    categoryCreateSchema.safeParse({
      slug: 'bad slug!',
      nameBn: 'x',
      nameEn: 'x',
    }).success,
    false
  );
});

test('communitySettingsUpdateSchema rejects empty and out-of-range updates', () => {
  assert.equal(communitySettingsUpdateSchema.safeParse({}).success, false);
  assert.equal(
    communitySettingsUpdateSchema.safeParse({ registrationOpen: false }).success,
    true
  );
  assert.equal(
    communitySettingsUpdateSchema.safeParse({ maxPostImages: 11 }).success,
    false
  );
});

test('analyticsQuerySchema defaults to 30 days and bounds the range', () => {
  assert.equal(analyticsQuerySchema.parse({}).days, 30);
  assert.equal(analyticsQuerySchema.safeParse({ days: '0' }).success, false);
  assert.equal(analyticsQuerySchema.safeParse({ days: '366' }).success, false);
});
