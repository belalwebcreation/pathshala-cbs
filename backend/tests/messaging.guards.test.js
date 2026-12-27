import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv, VALID_OBJECT_ID } from './helpers.js';

setTestEnv();

const {
  createDirectConversationSchema,
  createGroupSchema,
  sendMessageSchema,
  editMessageSchema,
  messageReactionSchema,
  addGroupMembersSchema,
} = await import('../src/validators/messaging.validator.js');
const { messagingService } = await import('../src/services/messaging.service.js');

const OTHER_ID = '507f1f77bcf86cd799439012';

test('createDirectConversationSchema requires a valid recipient id', () => {
  assert.equal(
    createDirectConversationSchema.safeParse({ recipientId: OTHER_ID }).success,
    true
  );
  assert.equal(
    createDirectConversationSchema.safeParse({ recipientId: 'me' }).success,
    false
  );
  assert.equal(createDirectConversationSchema.safeParse({}).success, false);
});

test('messaging guard: cannot start a direct conversation with yourself', async () => {
  // This check runs before any DB access, so it is testable without MongoDB.
  // The UserBlock check that follows it needs a real DB — see db.integration.test.js.
  await assert.rejects(
    () => messagingService.getOrCreateDirect(VALID_OBJECT_ID, VALID_OBJECT_ID),
    (err) => err.statusCode === 400
  );
});

test('sendMessageSchema defaults to text and bounds content length', () => {
  const parsed = sendMessageSchema.parse({ content: 'হ্যালো' });
  assert.equal(parsed.type, 'text');
  assert.equal(
    sendMessageSchema.safeParse({ content: 'x'.repeat(4001) }).success,
    false
  );
  assert.equal(sendMessageSchema.safeParse({ type: 'sticker' }).success, false);
  assert.equal(
    sendMessageSchema.safeParse({ type: 'image', attachmentId: VALID_OBJECT_ID })
      .success,
    true
  );
  assert.equal(
    sendMessageSchema.safeParse({ type: 'image', attachmentId: 'nope' }).success,
    false
  );
});

test('editMessageSchema rejects empty edits', () => {
  assert.equal(editMessageSchema.safeParse({ content: '  ' }).success, false);
  assert.equal(editMessageSchema.safeParse({ content: 'edited' }).success, true);
});

test('createGroupSchema / addGroupMembersSchema validate member ids', () => {
  assert.equal(
    createGroupSchema.safeParse({ name: 'পাঠচক্র', memberIds: [OTHER_ID] }).success,
    true
  );
  assert.equal(
    createGroupSchema.safeParse({ name: 'x', memberIds: [] }).success,
    false
  );
  assert.equal(
    createGroupSchema.safeParse({ name: 'পাঠচক্র', memberIds: ['bad'] }).success,
    false
  );
  assert.equal(addGroupMembersSchema.safeParse({ memberIds: [] }).success, false);
  assert.equal(
    addGroupMembersSchema.safeParse({ memberIds: [OTHER_ID] }).success,
    true
  );
});

test('messageReactionSchema requires a short emoji', () => {
  assert.equal(messageReactionSchema.safeParse({ emoji: '❤️' }).success, true);
  assert.equal(messageReactionSchema.safeParse({ emoji: '' }).success, false);
  assert.equal(
    messageReactionSchema.safeParse({ emoji: 'x'.repeat(17) }).success,
    false
  );
});
