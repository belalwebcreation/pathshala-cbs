import assert from 'node:assert/strict';
import test from 'node:test';
import { setTestEnv } from './helpers.js';

setTestEnv({
  GOOGLE_CLIENT_ID: 'test-client.apps.googleusercontent.com',
  GOOGLE_CLIENT_SECRET: 'test-secret',
  GOOGLE_REDIRECT_URI: 'http://localhost:5000/api/v1/storage/google/callback',
});

const ME = '507f1f77bcf86cd799439011';
const OTHER = '507f1f77bcf86cd799439012';
const CONV = '507f1f77bcf86cd799439013';
const ATTACHMENT = '507f1f77bcf86cd799439014';

const lean = (value) => ({ lean: async () => value, select() { return this; } });

test('Drive access never returns the owner token; link fallback has no token', async () => {
  const { GoogleDriveStorageProvider } = await import(
    '../src/integrations/storage/GoogleDriveStorageProvider.js'
  );
  const provider = new GoogleDriveStorageProvider();
  provider.getFileMetadata = async () => ({
    id: 'file-1', name: 'v.mp4', mimeType: 'video/mp4', size: '10', trashed: false,
  });
  const link = await provider.getAuthorizedFileAccess({
    accessToken: 'OWNER-SECRET', providerFileId: 'file-1', linkAccess: true,
  });
  assert.equal(link.accessToken, null);
  assert.ok(!JSON.stringify(link).includes('OWNER-SECRET'));
  assert.ok(link.streamUrl.includes('drive.usercontent.google.com'));
  assert.equal(link.isPublic, true);
});

test('sendMessage rejects attachment owned by someone else / other conversation (IDOR)', async () => {
  const { ConversationParticipant } = await import('../src/models/ConversationParticipant.js');
  const { Conversation } = await import('../src/models/Conversation.js');
  const { Follow } = await import('../src/models/Follow.js');
  const { UserBlock } = await import('../src/models/UserBlock.js');
  const { User } = await import('../src/models/User.js');
  const { MessageAttachment } = await import('../src/models/MessageAttachment.js');
  const { messagingService } = await import('../src/services/messaging.service.js');

  const originals = {
    cpFindOne: ConversationParticipant.findOne,
    convFindById: Conversation.findById,
    followExists: Follow.exists,
    blockExists: UserBlock.exists,
    userFindById: User.findById,
    attExists: MessageAttachment.exists,
  };
  ConversationParticipant.findOne = () => lean({ role: 'member', userId: ME });
  Conversation.findById = () => lean({ _id: CONV, type: 'private', directKey: `${ME}:${OTHER}` });
  Follow.exists = async () => true;
  UserBlock.exists = async () => false;
  User.findById = () => lean({ privacy: { allowMessages: true }, status: 'active' });
  MessageAttachment.exists = async () => null; // not owned by sender in this conversation
  try {
    await assert.rejects(
      () => messagingService.sendMessage(CONV, ME, { type: 'image', attachmentId: ATTACHMENT }),
      (err) => err.code === 'ATTACHMENT_NOT_OWNED'
    );
  } finally {
    ConversationParticipant.findOne = originals.cpFindOne;
    Conversation.findById = originals.convFindById;
    Follow.exists = originals.followExists;
    UserBlock.exists = originals.blockExists;
    User.findById = originals.userFindById;
    MessageAttachment.exists = originals.attExists;
  }
});

test('assertPrivateChatAllowed enforces block and allowMessages=false', async () => {
  const { UserBlock } = await import('../src/models/UserBlock.js');
  const { User } = await import('../src/models/User.js');
  const { assertPrivateChatAllowed } = await import('../src/services/messaging.service.js');
  const origBlock = UserBlock.exists;
  const origUser = User.findById;
  try {
    UserBlock.exists = async () => true;
    await assert.rejects(
      () => assertPrivateChatAllowed(ME, OTHER),
      (err) => err.code === 'USER_BLOCKED'
    );
    UserBlock.exists = async () => false;
    User.findById = () => lean({ privacy: { allowMessages: false }, status: 'active' });
    await assert.rejects(
      () => assertPrivateChatAllowed(ME, OTHER),
      (err) => err.code === 'MESSAGES_NOT_ALLOWED'
    );
  } finally {
    UserBlock.exists = origBlock;
    User.findById = origUser;
  }
});
