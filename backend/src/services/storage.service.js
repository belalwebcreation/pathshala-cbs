import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import {
  DRIVE_MINIMAL_SCOPE,
} from '../integrations/storage/GoogleDriveStorageProvider.js';
import { getStorageProvider } from '../integrations/storage/storageFactory.js';
import { ConnectedStorageAccount } from '../models/ConnectedStorageAccount.js';
import { ConversationParticipant } from '../models/ConversationParticipant.js';
import { MessageAttachment } from '../models/MessageAttachment.js';
import { StorageFile } from '../models/StorageFile.js';
import { StorageOperationLog } from '../models/StorageOperationLog.js';
import { StoragePermission } from '../models/StoragePermission.js';
import { User } from '../models/User.js';
import { Conversation } from '../models/Conversation.js';
import { ALLOWED_MEDIA_MIME_TYPES } from '../middlewares/upload.middleware.js';
import { followBackRequiredError, isMutualFollow } from './messaging.service.js';
import { ApiError } from '../utils/ApiError.js';
import { decryptSecret, encryptSecret } from '../utils/tokenCipher.js';

function signOAuthState(userId) {
  return jwt.sign({ sub: String(userId), purpose: 'drive_oauth' }, env.JWT_ACCESS_SECRET, {
    expiresIn: '10m',
  });
}

function verifyOAuthState(stateToken) {
  try {
    const payload = jwt.verify(stateToken, env.JWT_ACCESS_SECRET);
    if (payload.purpose !== 'drive_oauth' || !payload.sub) {
      throw new Error('Invalid purpose');
    }
    return String(payload.sub);
  } catch {
    throw ApiError.badRequest('Invalid or expired OAuth state parameter', null, 'INVALID_OAUTH_STATE');
  }
}

async function logOp({ userId, provider = 'google_drive', operation, outcome, errorCode = '', sizeBytes = 0 }) {
  await StorageOperationLog.create({
    userId,
    provider,
    operation,
    outcome,
    errorCode,
    sizeBytes,
  }).catch(() => {});
}

async function getValidDriveAccessToken(userId) {
  const account = await ConnectedStorageAccount.findOne({
    userId,
    provider: 'google_drive',
  }).select('+encryptedAccessToken +encryptedRefreshToken +accountEmailHint');

  if (!account || account.status === 'disconnected') {
    throw ApiError.badRequest(
      'Personal Google Drive is not connected. Connect Drive in Storage Settings first.',
      null,
      'DRIVE_NOT_CONNECTED'
    );
  }
  if (account.status === 'revoked') {
    throw ApiError.unauthorized(
      'Google Drive permission was revoked. Please reconnect Drive.',
      'DRIVE_TOKEN_REVOKED'
    );
  }

  const now = Date.now();
  const notExpired = account.tokenExpiresAt && account.tokenExpiresAt.getTime() - 60000 > now;
  if (notExpired && account.encryptedAccessToken) {
    return { accessToken: decryptSecret(account.encryptedAccessToken), account };
  }

  if (!account.encryptedRefreshToken) {
    account.status = 'expired';
    await account.save();
    throw ApiError.unauthorized('Google Drive token expired; please reconnect.', 'DRIVE_TOKEN_EXPIRED');
  }

  const drive = getStorageProvider('google_drive');
  try {
    const refreshToken = decryptSecret(account.encryptedRefreshToken);
    const refreshed = await drive.refreshAccessToken(refreshToken);
    account.encryptedAccessToken = encryptSecret(refreshed.access_token);
    account.tokenExpiresAt = refreshed.expiry_date
      ? new Date(refreshed.expiry_date)
      : new Date(Date.now() + 3600 * 1000);
    account.status = 'connected';
    await account.save();
    return { accessToken: refreshed.access_token, account };
  } catch (err) {
    account.status = 'revoked';
    await account.save();
    await logOp({ userId, operation: 'access', outcome: 'revoked', errorCode: err.code || 'REFRESH_FAILED' });
    throw ApiError.unauthorized('Google Drive access could not be refreshed; please reconnect.', 'DRIVE_TOKEN_REVOKED');
  }
}


/**
 * Revoke the anyone-with-link reader grant on ONE StorageFile, using the
 * owner's Drive token server-side only (the owner token is never returned
 * to any client, and media bytes never proxy through this server).
 * No-op when the file was never link-shared. Legacy files granted before
 * linkPermissionId was persisted (linkAccessGrantedAt set, id missing)
 * are revoked by discovering the anyone permission on Drive.
 * Clears linkPermissionId/linkAccessGrantedAt and persists that clearing,
 * so a later authorized access can re-grant cleanly. Throws on Drive/DB
 * failure; bulk/delete callers below treat it as best-effort per file.
 */
/**
 * Forwarding creates a second StorageFile row for the SAME Drive file
 * (same providerFileId, scoped to the target conversation). The Drive
 * file and its anyone-link permission are therefore shared between
 * rows: deleting/revoking through one row must not break another
 * chat's still-active copy. Count those sibling rows before any
 * Drive-side delete/revoke. `excludeRowIds` lets a bulk caller that is
 * removing every row in a batch ignore its own batch-mates.
 */
export async function countOtherActiveStorageFileRows(file, { excludeRowIds = [] } = {}) {
  if (!file?.providerFileId) return 0;
  const excluded = [...new Map([file._id, ...excludeRowIds].filter(Boolean).map((id) => [String(id), id])).values()];
  return StorageFile.countDocuments({
    provider: file.provider || 'google_drive',
    providerFileId: file.providerFileId,
    status: 'active',
    ...(excluded.length ? { _id: { $nin: excluded } } : {}),
  });
}

/**
 * Preserve the anyone-link permission record when THIS row is about to
 * forget it (revoke-while-shared, safe-delete, auto-clean) but a
 * forwarded sibling row for the same Drive file stays active. Without
 * this, the sibling (created by forwarding, link fields null) would
 * later be the last row and revokeLinkAccess would early-return
 * 'no_link_access', leaving the Drive anyone-grant live forever.
 * Transfers linkPermissionId/linkAccessGrantedAt to ONE active sibling
 * that lacks a permission id (a sibling already holding the id needs
 * nothing). Call BEFORE clearing/deleting this row. `excludeRowIds`
 * keeps batch-mates that are being removed together from receiving it.
 */
export async function transferLinkAccessToActiveSibling(file, { excludeRowIds = [] } = {}) {
  if (!file?.providerFileId || (!file.linkPermissionId && !file.linkAccessGrantedAt)) {
    return { transferred: false, reason: 'no_link_access' };
  }
  const excluded = [...new Map([file._id, ...excludeRowIds].filter(Boolean).map((id) => [String(id), id])).values()];
  const result = await StorageFile.updateOne(
    {
      provider: file.provider || 'google_drive',
      providerFileId: file.providerFileId,
      status: 'active',
      ...(excluded.length ? { _id: { $nin: excluded } } : {}),
      // Only a sibling lacking the permission id needs the transfer;
      // this also covers legacy siblings with a grant date but no id.
      $or: [
        { linkPermissionId: null },
        { linkPermissionId: '' },
        { linkPermissionId: { $exists: false } },
      ],
    },
    {
      $set: {
        linkPermissionId: file.linkPermissionId || null,
        linkAccessGrantedAt: file.linkAccessGrantedAt || null,
      },
    }
  );
  const transferred = (result?.modifiedCount ?? result?.matchedCount ?? 0) > 0;
  return { transferred, ...(transferred ? {} : { reason: 'no_sibling_lacking_link_access' }) };
}

async function clearLinkAccessFields(file) {
  file.linkPermissionId = null;
  file.linkAccessGrantedAt = null;
  if (typeof file.save === 'function') {
    await file.save();
  } else if (file._id) {
    await StorageFile.updateOne(
      { _id: file._id },
      { $set: { linkPermissionId: null, linkAccessGrantedAt: null } }
    );
  }
}

export async function revokeLinkAccess(file, { accessToken = null, excludeRowIds = [] } = {}) {
  if (!file || (!file.linkPermissionId && !file.linkAccessGrantedAt)) {
    return { revoked: false, reason: 'no_link_access' };
  }
  // Shared forwarded copy still active elsewhere: the anyone-link
  // permission belongs to the shared Drive file, so revoking it here
  // would break that other chat. Only forget this row's link state;
  // the last remaining row revokes for real.
  const sharedRows = await countOtherActiveStorageFileRows(file, { excludeRowIds });
  if (sharedRows > 0) {
    // Hand the permission record to a sibling lacking it BEFORE this
    // row forgets it, or the last remaining row could never revoke.
    const { transferred } = await transferLinkAccessToActiveSibling(file, { excludeRowIds });
    await clearLinkAccessFields(file);
    return { revoked: false, reason: 'shared_provider_file', sharedRows, linkAccessTransferred: transferred };
  }
  const token = accessToken || (await getValidDriveAccessToken(file.ownerId)).accessToken;
  const drive = getStorageProvider(file.provider || 'google_drive');
  const permissionId = file.linkPermissionId || null;
  const result = typeof drive.revokeLinkAccess === 'function'
    ? await drive.revokeLinkAccess({ accessToken: token, providerFileId: file.providerFileId, permissionId })
    : await drive.revokeFileAccess({ accessToken: token, providerFileId: file.providerFileId, permissionId });
  await clearLinkAccessFields(file);
  return {
    revoked: result?.revoked !== false,
    permissionIds: result?.permissionIds || (permissionId ? [permissionId] : []),
  };
}

/** Active Drive files whose anyone-link fallback is (or may be) live. */
function linkGrantedFilter(extra = {}) {
  return {
    provider: 'google_drive',
    status: 'active',
    $or: [
      { linkPermissionId: { $type: 'string', $ne: '' } },
      { linkAccessGrantedAt: { $type: 'date' } },
    ],
    ...extra,
  };
}

/**
 * Best-effort bulk revocation: one owner's broken Drive connection or one
 * failed Drive call must not stop the rest, and must never fail the
 * caller's own action (block/unfollow/kick). Failures are counted, and a
 * file whose revocation failed keeps its saved permissionId for retry.
 */
async function revokeLinkAccessForFiles(files) {
  const tokenByOwner = new Map();
  let revokedCount = 0;
  let failedCount = 0;
  for (const file of files) {
    try {
      const ownerKey = String(file.ownerId);
      if (!tokenByOwner.has(ownerKey)) {
        tokenByOwner.set(
          ownerKey,
          getValidDriveAccessToken(file.ownerId).then(({ accessToken }) => accessToken)
        );
      }
      const { revoked } = await revokeLinkAccess(file, {
        accessToken: await tokenByOwner.get(ownerKey),
        // Rows in this same batch are all being revoked together, so
        // they must not count as "shared elsewhere" for each other.
        excludeRowIds: files.map((f) => f._id),
      });
      if (revoked) revokedCount += 1;
    } catch {
      failedCount += 1;
    }
  }
  return { fileCount: files.length, revokedCount, failedCount };
}

/**
 * Revoke anyone-link access on every link-shared file in a conversation
 * (all owners: a departing/blocked user may hold any file's link, not
 * just their own). Remaining authorized members re-grant on next access
 * only if they still need the link fallback; own-token access is
 * unaffected. Never throws for per-file failures.
 */
export async function revokeLinkAccessForConversation(conversationId) {
  if (!conversationId) return { fileCount: 0, revokedCount: 0, failedCount: 0 };
  const files = await StorageFile.find(linkGrantedFilter({ conversationId }));
  return revokeLinkAccessForFiles(files);
}

/**
 * For block / unfollow / kick / leave callers (messaging/user services):
 * `userId` is the user losing access to `conversationId`; revocation is
 * conversation-wide for the reason above. Accepts either
 * (conversationId, userId) or ({ conversationId, userId }).
 */
export async function revokeLinkAccessForConversationUser(conversationId, userId) {
  if (conversationId && typeof conversationId === 'object') {
    ({ conversationId, userId } = conversationId);
  }
  const result = await revokeLinkAccessForConversation(conversationId);
  return {
    ...result,
    conversationId: conversationId ? String(conversationId) : null,
    userId: userId ? String(userId) : null,
  };
}

/**
 * For block/unfollow callers that have the two user ids but no
 * conversation id: finds their private conversation (if any) and revokes
 * anyone-link access on its link-shared files, both directions.
 */
export async function revokeLinkAccessBetweenUsers(userAId, userBId) {
  const empty = { fileCount: 0, revokedCount: 0, failedCount: 0 };
  if (!userAId || !userBId || String(userAId) === String(userBId)) return empty;
  const directKey = [String(userAId), String(userBId)].sort().join(':');
  const conversation = await Conversation.findOne({ directKey }).select('_id').lean();
  if (!conversation) return empty;
  return revokeLinkAccessForConversation(conversation._id);
}

/**
 * Delete-for-everyone hook (called by messaging.service
 * cleanupDeletedMessageMedia): revoke the anyone-link for this one
 * reference only. If other live attachments/messages still reference the
 * same Drive file (e.g. forwards), the link stays and only the reference
 * count drops. Never deletes the owner's Drive file, and never throws —
 * a broken owner Drive connection must not fail message deletion; the
 * caller still marks the attachment fileDeletedAt either way.
 */
export async function revokeLinkAccessForFile({
  storageFileId, attachmentId = null, conversationId = null, requesterId = null,
} = {}) {
  void conversationId; void requesterId; // accepted for caller context/logging
  if (!storageFileId) return { revoked: false, reason: 'no_file' };
  try {
    const file = await StorageFile.findById(storageFileId);
    if (!file || file.status === 'deleted') return { revoked: false, reason: 'not_found' };
    const otherReferences = await MessageAttachment.countDocuments({
      storageFileId: file._id,
      ...(attachmentId ? { _id: { $ne: attachmentId } } : {}),
      fileDeletedAt: null,
    }).catch(() => 0);
    const sharedRows = await countOtherActiveStorageFileRows(file).catch(() => 0);
    if (otherReferences > 0 || file.referenceCount > 1 || sharedRows > 0) {
      if (file.referenceCount > 1) {
        file.referenceCount -= 1;
        await file.save().catch(() => {});
      }
      return {
        revoked: false, reason: 'still_referenced',
        referenceCount: file.referenceCount, sharedRows,
      };
    }
    return await revokeLinkAccess(file);
  } catch {
    return { revoked: false, reason: 'revoke_failed' };
  }
}

export const MAX_DIRECT_UPLOAD_BYTES = 100 * 1024 * 1024; // 100 MB

/** Participant + mutual-follow gate shared by every media path. */
async function assertCanSendMedia(userId, conversationId) {
  const membership = await ConversationParticipant.exists({
    conversationId,
    userId,
    leftAt: null,
  });
  if (!membership) throw ApiError.forbidden('You are not a member of this conversation');
  const conversation = await Conversation.findById(conversationId).select('type directKey').lean();
  if (!conversation) throw ApiError.notFound('Conversation not found');
  if (conversation.type === 'private') {
    const otherId =
      conversation.directKey?.split(':').find((id) => id !== String(userId)) ||
      (await ConversationParticipant.findOne({ conversationId, userId: { $ne: userId }, leftAt: null })
        .select('userId').lean())?.userId;
    if (otherId && !(await isMutualFollow(userId, otherId))) throw followBackRequiredError();
  }
  return conversation;
}

function assertUploadable({ fileName, mimeType, sizeBytes }) {
  if (!fileName || String(fileName).length > 200) throw ApiError.badRequest('Valid fileName is required');
  if (!ALLOWED_MEDIA_MIME_TYPES.has(mimeType)) {
    throw ApiError.badRequest(`Unsupported file type: ${mimeType}`, null, 'UNSUPPORTED_MIME_TYPE');
  }
  if (!Number.isFinite(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_DIRECT_UPLOAD_BYTES) {
    throw ApiError.badRequest('File must be between 1 byte and 100 MB', null, 'FILE_TOO_LARGE');
  }
}

/** Persist metadata + share privately with verified-Google recipients. */
async function registerUploadedFile({ userId, conversationId, uploaded, durationSeconds = null }) {
  const storageFile = await StorageFile.create({
    ownerId: userId,
    conversationId,
    provider: 'google_drive',
    providerFileId: uploaded.providerFileId,
    originalName: uploaded.fileName,
    mimeType: uploaded.mimeType,
    sizeBytes: uploaded.sizeBytes,
    isPublic: false,
    referenceCount: 1,
    status: 'active',
  });
  const attachment = await MessageAttachment.create({
    conversationId,
    ownerId: userId,
    storageFileId: storageFile._id,
    fileName: uploaded.fileName,
    mimeType: uploaded.mimeType,
    sizeBytes: uploaded.sizeBytes,
    durationSeconds,
  });
  const drive = getStorageProvider('google_drive');
  const { accessToken } = await getValidDriveAccessToken(userId);
  const otherMembers = await ConversationParticipant.find({
    conversationId, userId: { $ne: userId }, leftAt: null,
  }).select('userId').lean();
  const recipientUsers = otherMembers.length
    ? await User.find({ _id: { $in: otherMembers.map((m) => m.userId) } })
        .select('+email emailVerified authProvider').lean()
    : [];
  const sharingSummary = [];
  for (const recipient of recipientUsers) {
    if (recipient.authProvider !== 'google' || !recipient.emailVerified || !recipient.email) {
      await StoragePermission.create({
        storageFileId: storageFile._id, grantedToUserId: recipient._id,
        status: 'pending', lastError: 'Recipient does not have a verified Google account email',
      });
      sharingSummary.push({ userId: String(recipient._id), status: 'pending' });
      continue;
    }
    try {
      const perm = await drive.shareFile({ accessToken, providerFileId: uploaded.providerFileId, recipientEmail: recipient.email });
      await StoragePermission.create({
        storageFileId: storageFile._id, grantedToUserId: recipient._id,
        providerPermissionId: perm.permissionId, status: 'granted',
      });
      sharingSummary.push({ userId: String(recipient._id), status: 'granted' });
    } catch (err) {
      await StoragePermission.create({
        storageFileId: storageFile._id, grantedToUserId: recipient._id,
        status: 'failed', lastError: err.message,
      });
      sharingSummary.push({ userId: String(recipient._id), status: 'failed' });
    }
  }
  await logOp({ userId, operation: 'upload', outcome: 'success', sizeBytes: uploaded.sizeBytes });
  return {
    storageFile: {
      id: String(storageFile._id), provider: storageFile.provider,
      fileName: storageFile.originalName, mimeType: storageFile.mimeType,
      sizeBytes: storageFile.sizeBytes, isPublic: false,
    },
    attachmentId: String(attachment._id),
    sharingSummary,
  };
}

export const storageService = {
  createGoogleConnectUrl(userId) {
    const drive = getStorageProvider('google_drive');
    const state = signOAuthState(userId);
    return { url: drive.buildAuthUrl(state), scope: DRIVE_MINIMAL_SCOPE };
  },

  /**
   * Finalize a Drive connect ONLY for the signed-in member who started
   * it. The OAuth callback itself never saves anything: it redirects
   * the code+state to the frontend (fragment), which calls this while
   * authenticated. Without this binding, an attacker could send their
   * own connect link to a victim, get them to click Allow, and attach
   * the victim's Drive to the attacker's account.
   */
  async finalizeGoogleConnect({ userId: signedInUserId, code, state }) {
    const stateUserId = verifyOAuthState(state);
    if (String(stateUserId) !== String(signedInUserId)) {
      throw ApiError.forbidden(
        'This Drive connection was started by a different account and was not completed.',
        'DRIVE_OAUTH_USER_MISMATCH'
      );
    }
    return this.handleGoogleCallback({ code, state });
  },

  async handleGoogleCallback({ code, state }) {
    const userId = verifyOAuthState(state);
    const drive = getStorageProvider('google_drive');

    const tokens = await drive.exchangeCodeForTokens(code);
    if (!tokens.access_token) {
      throw ApiError.internal('Google did not return an access token', 'OAUTH_TOKEN_MISSING');
    }

    const quota = await drive.checkStorageAvailability({ accessToken: tokens.access_token }).catch(() => ({}));

    // One personal Drive must never be attached to two site accounts.
    // (Without the account chooser Google silently reused the signed-in
    // account, so a second site account auto-connected the same Drive.)
    if (quota.emailAddress) {
      const clash = await ConnectedStorageAccount.findOne({
        provider: 'google_drive',
        accountEmailHint: quota.emailAddress,
        userId: { $ne: userId },
        status: 'connected',
      }).select('+accountEmailHint').lean();
      if (clash) {
        await drive.revokeToken(tokens.refresh_token || tokens.access_token).catch(() => {});
        throw ApiError.conflict(
          'This Google Drive is already connected to another Pathshala CBS account. Choose a different Google account.',
          'DRIVE_ALREADY_CONNECTED_ELSEWHERE'
        );
      }
    }

    const update = {
      status: 'connected',
      scope: DRIVE_MINIMAL_SCOPE,
      accountEmailHint: quota.emailAddress || '',
      encryptedAccessToken: encryptSecret(tokens.access_token),
      tokenExpiresAt: tokens.expiry_date
        ? new Date(tokens.expiry_date)
        : new Date(Date.now() + 3600 * 1000),
      quotaUsedBytes: quota.usageBytes ?? null,
      quotaLimitBytes: quota.limitBytes ?? null,
      lastCheckedAt: new Date(),
      disconnectedAt: null,
    };
    if (tokens.refresh_token) {
      update.encryptedRefreshToken = encryptSecret(tokens.refresh_token);
    }

    await ConnectedStorageAccount.findOneAndUpdate(
      { userId, provider: 'google_drive' },
      { $set: update },
      { upsert: true, new: true }
    );

    await logOp({ userId, operation: 'connect', outcome: 'success' });
    return { connected: true, scope: DRIVE_MINIMAL_SCOPE };
  },

  async getGoogleStatus(userId) {
    const account = await ConnectedStorageAccount.findOne({
      userId,
      provider: 'google_drive',
    }).select('+accountEmailHint').lean();

    if (!account) {
      return {
        provider: 'google_drive',
        connected: false,
        status: 'disconnected',
        scope: DRIVE_MINIMAL_SCOPE,
        quotaUsedBytes: null,
        quotaLimitBytes: null,
        lastCheckedAt: null,
      };
    }

    return {
      provider: 'google_drive',
      connected: account.status === 'connected',
      status: account.status,
      scope: account.scope,
      quotaUsedBytes: account.quotaUsedBytes,
      quotaLimitBytes: account.quotaLimitBytes,
      lastCheckedAt: account.lastCheckedAt,
      accountEmailHint: account.accountEmailHint || '',
    };
  },

  async disconnectGoogle(userId) {
    const account = await ConnectedStorageAccount.findOne({
      userId,
      provider: 'google_drive',
    }).select('+encryptedAccessToken +encryptedRefreshToken');

    if (!account) {
      return { disconnected: true };
    }

    const drive = getStorageProvider('google_drive');
    const tokenToRevoke = account.encryptedRefreshToken
      ? decryptSecret(account.encryptedRefreshToken)
      : account.encryptedAccessToken
        ? decryptSecret(account.encryptedAccessToken)
        : '';

    await drive.revokeToken(tokenToRevoke);

    account.status = 'disconnected';
    account.encryptedAccessToken = '';
    account.encryptedRefreshToken = '';
    account.tokenExpiresAt = null;
    account.disconnectedAt = new Date();
    await account.save();

    await logOp({ userId, operation: 'disconnect', outcome: 'success' });
    return { disconnected: true };
  },

  /**
   * Direct browser -> Google Drive upload (zero server bandwidth):
   * server only opens a pre-authorized resumable session; the browser
   * PUTs the bytes straight to Google, then calls completeDirectUpload.
   */
  async initDirectUpload({ userId, conversationId, fileName, mimeType, sizeBytes, origin }) {
    await assertCanSendMedia(userId, conversationId);
    assertUploadable({ fileName, mimeType, sizeBytes });
    const { accessToken } = await getValidDriveAccessToken(userId);
    const drive = getStorageProvider('google_drive');
    const { uploadUrl } = await drive.createResumableUploadSession({
      accessToken, fileName, mimeType, sizeBytes, origin,
    });
    return { uploadUrl, maxBytes: MAX_DIRECT_UPLOAD_BYTES };
  },

  async completeDirectUpload({ userId, conversationId, providerFileId, durationSeconds = null }) {
    await assertCanSendMedia(userId, conversationId);
    if (!providerFileId || String(providerFileId).length > 200) {
      throw ApiError.badRequest('providerFileId is required');
    }
    const existing = await StorageFile.findOne({ providerFileId }).lean();
    if (existing) throw ApiError.conflict('This file is already registered', 'FILE_ALREADY_REGISTERED');
    const { accessToken } = await getValidDriveAccessToken(userId);
    const drive = getStorageProvider('google_drive');
    // Verify against Drive itself: the file must exist in the sender's
    // Drive (drive.file scope means only app-created files are visible).
    const meta = await drive.getFileMetadata({ accessToken, providerFileId });
    if (meta.trashed) throw ApiError.badRequest('Uploaded file is in Drive trash', null, 'DRIVE_FILE_TRASHED');
    const uploaded = {
      providerFileId: meta.id,
      fileName: meta.name,
      mimeType: meta.mimeType,
      sizeBytes: Number(meta.size) || 0,
    };
    assertUploadable({ fileName: uploaded.fileName, mimeType: uploaded.mimeType, sizeBytes: uploaded.sizeBytes });
    const duration = Number.isFinite(durationSeconds) && durationSeconds > 0
      ? Math.min(Math.round(durationSeconds), 3600) : null;
    return registerUploadedFile({ userId, conversationId, uploaded, durationSeconds: duration });
  },

  /** Legacy server-proxied upload (kept as fallback; prefer direct). */
  async uploadConversationMedia({ userId, conversationId, file }) {
    await assertCanSendMedia(userId, conversationId);
    assertUploadable({ fileName: file.originalname, mimeType: file.mimetype, sizeBytes: file.size });
    const { accessToken } = await getValidDriveAccessToken(userId);
    const drive = getStorageProvider('google_drive');
    let uploaded;
    try {
      uploaded = await drive.uploadFile({
        accessToken, buffer: file.buffer, fileName: file.originalname, mimeType: file.mimetype,
      });
    } catch (err) {
      await logOp({
        userId, operation: 'upload',
        outcome: err.code === 'DRIVE_QUOTA_EXCEEDED' ? 'quota_exceeded' : 'failed',
        errorCode: err.code || 'UPLOAD_FAILED', sizeBytes: file.size,
      });
      throw err;
    }
    return registerUploadedFile({ userId, conversationId, uploaded });
  },

  async getAuthorizedFileAccess({ fileId, requesterId }) {
    const file = await StorageFile.findOne({ _id: fileId, status: 'active' }).lean();
    if (!file) throw ApiError.notFound('Media file not found', 'FILE_NOT_FOUND');

    // Verify conversation membership if tied to a conversation
    if (file.conversationId) {
      const isMember = await ConversationParticipant.exists({
        conversationId: file.conversationId,
        userId: requesterId,
        leftAt: null,
      });
      if (!isMember) {
        throw ApiError.forbidden('You are not authorized to access this media file');
      }
    } else if (String(file.ownerId) !== String(requesterId)) {
      throw ApiError.forbidden('You are not authorized to access this file');
    }

    const drive = getStorageProvider(file.provider);
    const { accessToken: ownerToken } = await getValidDriveAccessToken(file.ownerId);

    // 1) Preferred: stream with the REQUESTER's own Drive token. The file
    //    was shared to their verified Google email at upload time; if the
    //    share is missing/pending and they have a Google email, grant it
    //    now (server-side, owner token never leaves the server).
    let ownToken = null;
    try {
      const mine = await getValidDriveAccessToken(requesterId);
      // Verify the requester's own account can actually see the file
      // (drive.file scope + share). Throws when it cannot.
      await drive.getFileMetadata({ accessToken: mine.accessToken, providerFileId: file.providerFileId });
      ownToken = mine.accessToken;
    } catch {
      try {
        const requester = await User.findById(requesterId)
          .select('+email emailVerified authProvider').lean();
        if (requester?.authProvider === 'google' && requester.emailVerified && requester.email) {
          await drive.shareFile({
            accessToken: ownerToken, providerFileId: file.providerFileId,
            recipientEmail: requester.email,
          }).catch(() => {});
          const mine = await getValidDriveAccessToken(requesterId);
          await drive.getFileMetadata({ accessToken: mine.accessToken, providerFileId: file.providerFileId });
          ownToken = mine.accessToken;
        }
      } catch { ownToken = null; }
    }

    if (ownToken) {
      const access = await drive.getAuthorizedFileAccess({
        accessToken: ownToken, providerFileId: file.providerFileId, ownAccessToken: ownToken,
      });
      await logOp({ userId: requesterId, provider: file.provider, operation: 'access', outcome: 'success' });
      return access;
    }

    // 2) Fallback without Render bandwidth and without leaking any token:
    //    anyone-with-the-link reader permission on this single file.
    //    Trade-off (reported): anyone who obtains the unguessable file
    //    link can view that one file; no Drive account access is exposed.
    if (!file.linkPermissionId) {
      // Forwarded copies share one Drive file + one anyone-link grant:
      // reuse a sibling row's saved permission id instead of stacking a
      // duplicate grant on the same Drive file.
      const sibling = await StorageFile.findOne({
        provider: file.provider,
        providerFileId: file.providerFileId,
        status: 'active',
        _id: { $ne: file._id },
        linkPermissionId: { $type: 'string', $ne: '' },
      }).lean().catch(() => null);
      if (sibling?.linkPermissionId) {
        await StorageFile.updateOne(
          { _id: file._id },
          {
            $set: {
              linkAccessGrantedAt: sibling.linkAccessGrantedAt || new Date(),
              linkPermissionId: sibling.linkPermissionId,
            },
          }
        );
      } else {
      // Also backfills the permission id for legacy files granted before
      // it was persisted. Persist BEFORE returning the link: if the id
      // cannot be saved, fail closed rather than hand out a link that
      // could never be revoked. The id itself is never sent to clients.
      const perm = await drive.shareAnyoneWithLink({
        accessToken: ownerToken, providerFileId: file.providerFileId,
      });
      await StorageFile.updateOne(
        { _id: file._id },
        {
          $set: {
            linkAccessGrantedAt: new Date(),
            linkPermissionId: perm?.permissionId || perm?.id || null,
          },
        }
      );
      }
    }
    const access = await drive.getAuthorizedFileAccess({
      accessToken: ownerToken, providerFileId: file.providerFileId, linkAccess: true,
    });
    await logOp({ userId: requesterId, provider: file.provider, operation: 'access', outcome: 'success' });
    return access;
  },


  // Anyone-link revocation (see exported helpers above). Block/unfollow/
  // kick/leave callers in messaging/user services should call
  // revokeLinkAccessForConversationUser / revokeLinkAccessBetweenUsers
  // after their own state change; both are best-effort and never throw
  // for per-file Drive failures.
  revokeLinkAccess(file, options) {
    return revokeLinkAccess(file, options);
  },

  revokeLinkAccessForConversation(conversationId) {
    return revokeLinkAccessForConversation(conversationId);
  },

  revokeLinkAccessForConversationUser(conversationId, userId) {
    return revokeLinkAccessForConversationUser(conversationId, userId);
  },

  revokeLinkAccessBetweenUsers(userAId, userBId) {
    return revokeLinkAccessBetweenUsers(userAId, userBId);
  },

  revokeLinkAccessForFile(args) {
    return revokeLinkAccessForFile(args);
  },

  /** Own Messenger files summary + auto-clean setting. */
  async getAutoClean(userId) {
    const account = await ConnectedStorageAccount.findOne({ userId, provider: 'google_drive' })
      .select('autoCleanMode lastAutoCleanAt status').lean();
    const files = await StorageFile.find({
      ownerId: userId, provider: 'google_drive', status: 'active', conversationId: { $ne: null },
    }).select('sizeBytes createdAt').lean();
    return {
      mode: account?.autoCleanMode || 'off',
      connected: account?.status === 'connected',
      lastAutoCleanAt: account?.lastAutoCleanAt || null,
      fileCount: files.length,
      totalBytes: files.reduce((sum, f) => sum + (f.sizeBytes || 0), 0),
    };
  },

  async updateAutoClean(userId, mode) {
    if (!['off', 'daily', 'weekly'].includes(mode)) {
      throw ApiError.badRequest('mode must be off, daily or weekly', null, 'INVALID_AUTO_CLEAN_MODE');
    }
    await ConnectedStorageAccount.findOneAndUpdate(
      { userId, provider: 'google_drive' },
      { $set: { autoCleanMode: mode } },
      { upsert: false }
    );
    return this.getAutoClean(userId);
  },

  /**
   * Delete ONLY the owner's own Messenger files from their Drive.
   * olderThanDays=null deletes all (Clean now); 1/7 for daily/weekly.
   * Message text stays; attachment marked fileDeletedAt -> placeholder.
   */
  async cleanOwnMessengerFiles(userId, { olderThanDays = null } = {}) {
    const filter = {
      ownerId: userId, provider: 'google_drive', status: 'active', conversationId: { $ne: null },
    };
    if (olderThanDays != null) {
      filter.createdAt = { $lt: new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000) };
    }
    const files = await StorageFile.find(filter);
    if (!files.length) return { deletedCount: 0, freedBytes: 0, failedCount: 0 };
    const { accessToken } = await getValidDriveAccessToken(userId);
    const drive = getStorageProvider('google_drive');
    let deletedCount = 0; let freedBytes = 0; let failedCount = 0;
    // Forwarded copies are extra rows for the same Drive file. Group by
    // providerFileId so the Drive file is deleted at most once, and only
    // when no active row OUTSIDE this batch still references it (another
    // chat's copy must keep working). Rows in the batch are all marked
    // deleted either way; freed bytes count once per Drive file.
    const groups = new Map();
    for (const file of files) {
      const key = file.providerFileId;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(file);
    }
    for (const group of groups.values()) {
      try {
        const sharedRows = await countOtherActiveStorageFileRows(group[0], {
          excludeRowIds: group.map((f) => f._id),
        });
        if (sharedRows === 0) {
          // Revoke the anyone-link first (best-effort): deleting the file
          // is stronger, but if the delete then fails the public link
          // must not stay live.
          const linkRow = group.find((f) => f.linkPermissionId || f.linkAccessGrantedAt) || group[0];
          await revokeLinkAccess(linkRow, {
            accessToken, excludeRowIds: group.map((f) => f._id),
          }).catch(() => {});
          await drive.deleteFile({ accessToken, providerFileId: group[0].providerFileId });
          freedBytes += group[0].sizeBytes || 0;
        } else {
          // Shared copy outside the batch stays active: preserve the
          // link permission record on a sibling lacking it before the
          // batch rows below clear their link fields.
          const linkRow = group.find((f) => f.linkPermissionId || f.linkAccessGrantedAt);
          if (linkRow) {
            await transferLinkAccessToActiveSibling(linkRow, {
              excludeRowIds: group.map((f) => f._id),
            });
          }
        }
        for (const file of group) {
          file.status = 'deleted'; file.referenceCount = 0; file.deletedAt = new Date();
          file.linkPermissionId = null; file.linkAccessGrantedAt = null;
          await file.save();
          await MessageAttachment.updateMany(
            { storageFileId: file._id, ownerId: userId },
            { $set: { fileDeletedAt: new Date() } }
          );
          await StoragePermission.updateMany(
            { storageFileId: file._id }, { $set: { status: 'revoked' } }
          ).catch(() => {});
          deletedCount += 1;
        }
      } catch { failedCount += group.length; }
    }
    await ConnectedStorageAccount.updateOne(
      { userId, provider: 'google_drive' }, { $set: { lastAutoCleanAt: new Date() } }
    ).catch(() => {});
    await logOp({ userId, operation: 'delete', outcome: failedCount ? 'failed' : 'success', sizeBytes: freedBytes });
    return { deletedCount, freedBytes, failedCount };
  },

  /** Hourly sweep: daily = older than 1 day, weekly = older than 7 days. */
  async runAutoCleanSweep() {
    const accounts = await ConnectedStorageAccount.find({
      provider: 'google_drive', status: 'connected', autoCleanMode: { $in: ['daily', 'weekly'] },
    }).select('userId autoCleanMode').lean();
    let totalDeleted = 0;
    for (const account of accounts) {
      try {
        const result = await this.cleanOwnMessengerFiles(account.userId, {
          olderThanDays: account.autoCleanMode === 'daily' ? 1 : 7,
        });
        totalDeleted += result.deletedCount;
      } catch { /* one user failing must not stop the sweep */ }
    }
    return { users: accounts.length, totalDeleted };
  },

  async safeDeleteFile({ fileId, requesterId }) {
    const file = await StorageFile.findById(fileId);
    if (!file || file.status === 'deleted') throw ApiError.notFound('File not found');

    if (String(file.ownerId) !== String(requesterId)) {
      throw ApiError.forbidden('Only the file owner can delete this file');
    }

    // Safe reference tracking: never delete a shared Drive file while other messages reference it
    if (file.referenceCount > 1) {
      file.referenceCount -= 1;
      await file.save();
      return { deleted: false, referenceCount: file.referenceCount };
    }

    // Forwarded copy elsewhere still active: mark only THIS row deleted
    // and keep the shared Drive file (and its link) for the other chat.
    const sharedRows = await countOtherActiveStorageFileRows(file);
    if (sharedRows > 0) {
      // Preserve the link permission record on a sibling lacking it
      // before this row is deleted and its link fields cleared.
      await transferLinkAccessToActiveSibling(file);
      file.status = 'deleted';
      file.referenceCount = 0;
      file.deletedAt = new Date();
      file.linkPermissionId = null;
      file.linkAccessGrantedAt = null;
      await file.save();
      await logOp({ userId: requesterId, provider: file.provider, operation: 'delete', outcome: 'success' });
      return { deleted: true, sharedRows, driveFileKept: true };
    }

    const { accessToken } = await getValidDriveAccessToken(file.ownerId);
    const drive = getStorageProvider(file.provider);
    // Revoke the anyone-link first (best-effort, as in auto-clean):
    // if the delete fails, the public link must not stay live. The
    // referenceCount > 1 path above deliberately keeps the link,
    // because other messages still reference this file.
    await revokeLinkAccess(file, { accessToken }).catch(() => {});
    await drive.deleteFile({ accessToken, providerFileId: file.providerFileId });

    file.status = 'deleted';
    file.referenceCount = 0;
    file.deletedAt = new Date();
    file.linkPermissionId = null;
    file.linkAccessGrantedAt = null;
    await file.save();

    await logOp({ userId: requesterId, provider: file.provider, operation: 'delete', outcome: 'success' });
    return { deleted: true };
  },
};
