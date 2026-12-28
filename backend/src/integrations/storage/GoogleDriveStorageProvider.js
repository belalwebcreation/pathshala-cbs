import { OAuth2Client } from 'google-auth-library';
import { env } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { StorageProviderInterface } from './StorageProvider.interface.js';

export const DRIVE_MINIMAL_SCOPE = 'https://www.googleapis.com/auth/drive.file';
const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';

function ensureOAuthConfigured() {
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET || !env.GOOGLE_REDIRECT_URI) {
    throw ApiError.internal(
      'Google Drive OAuth is not configured on the server (set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI)',
      'GOOGLE_DRIVE_NOT_CONFIGURED'
    );
  }
  return new OAuth2Client(
    env.GOOGLE_CLIENT_ID,
    env.GOOGLE_CLIENT_SECRET,
    env.GOOGLE_REDIRECT_URI
  );
}

function buildMultipartBody({ metadata, buffer, mimeType }) {
  const boundary = `pcbs_${Date.now().toString(36)}`;
  const header = Buffer.from(
    `--${boundary}\r\n` +
      'Content-Type: application/json; charset=UTF-8\r\n\r\n' +
      `${JSON.stringify(metadata)}\r\n` +
      `--${boundary}\r\n` +
      `Content-Type: ${mimeType}\r\n\r\n`,
    'utf8'
  );
  const footer = Buffer.from(`\r\n--${boundary}--`, 'utf8');
  return {
    contentType: `multipart/related; boundary=${boundary}`,
    body: Buffer.concat([header, buffer, footer]),
  };
}

function mapDriveError(status, payload) {
  const reason = payload?.error?.errors?.[0]?.reason || '';
  const message = payload?.error?.message || 'Google Drive API error';
  if (status === 401) {
    return ApiError.unauthorized('Google Drive authorization expired or revoked', 'DRIVE_TOKEN_REVOKED');
  }
  if (status === 403 && reason === 'storageQuotaExceeded') {
    return new ApiError(507, 'Sender Google Drive storage quota is full', {
      code: 'DRIVE_QUOTA_EXCEEDED',
    });
  }
  if (status === 403 && reason === 'rateLimitExceeded') {
    return new ApiError(429, 'Google Drive API rate limit reached; please retry shortly', {
      code: 'DRIVE_RATE_LIMITED',
    });
  }
  if (status === 404) {
    return ApiError.notFound('File is no longer available on Google Drive', 'DRIVE_FILE_MISSING');
  }
  return new ApiError(status >= 400 && status < 600 ? status : 502, message, {
    code: 'DRIVE_API_ERROR',
  });
}

/**
 * Google Drive v3 storage provider using narrow `drive.file` scope.
 * - A sender's OAuth token is NEVER returned to another user's browser.
 * - Preferred access: file shared to the recipient's Google email and
 *   streamed browser->Google with the RECIPIENT's own token.
 * - Fallback (recipient has no usable Drive connection): an
 *   anyone-with-the-link reader permission on that single file only,
 *   streamed browser->Google with no token at all. Bytes never proxy
 *   through our server either way.
 */
export class GoogleDriveStorageProvider extends StorageProviderInterface {
  buildAuthUrl(state) {
    const client = ensureOAuthConfigured();
    return client.generateAuthUrl({
      access_type: 'offline',
      prompt: 'select_account consent',
      scope: [DRIVE_MINIMAL_SCOPE, 'openid', 'email'],
      state,
    });
  }

  async exchangeCodeForTokens(code) {
    const client = ensureOAuthConfigured();
    const { tokens } = await client.getToken(code);
    return tokens;
  }

  async refreshAccessToken(refreshToken) {
    const client = ensureOAuthConfigured();
    client.setCredentials({ refresh_token: refreshToken });
    const { credentials } = await client.refreshAccessToken();
    return credentials;
  }

  async revokeToken(token) {
    if (!token) return;
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    }).catch(() => {
      // Token may already be revoked externally; caller still clears local encrypted state
    });
  }

  async uploadFile({ accessToken, buffer, fileName, mimeType, description = 'Pathshala CBS private media' }) {
    const { contentType, body } = buildMultipartBody({
      metadata: { name: fileName, description },
      buffer,
      mimeType,
    });

    const res = await fetch(
      `${DRIVE_UPLOAD_BASE}/files?uploadType=multipart&fields=id,name,mimeType,size`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': contentType,
        },
        body,
      }
    );

    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw mapDriveError(res.status, data);

    return {
      providerFileId: data.id,
      fileName: data.name || fileName,
      mimeType: data.mimeType || mimeType,
      sizeBytes: Number(data.size) || buffer.length,
    };
  }

  /**
   * Create a resumable upload session. The returned session URL is
   * pre-authorized: the browser PUTs file bytes straight to Google,
   * so media never passes through (or bills bandwidth to) our server.
   * No OAuth access token is exposed to the browser.
   */
  async createResumableUploadSession({ accessToken, fileName, mimeType, sizeBytes, origin }) {
    const res = await fetch(
      `${DRIVE_UPLOAD_BASE}/files?uploadType=resumable&fields=id,name,mimeType,size`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json; charset=UTF-8',
          'X-Upload-Content-Type': mimeType,
          'X-Upload-Content-Length': String(sizeBytes),
          ...(origin ? { Origin: origin } : {}),
        },
        body: JSON.stringify({ name: fileName, description: 'Pathshala CBS private media' }),
      }
    );
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw mapDriveError(res.status, data);
    }
    const uploadUrl = res.headers.get('location');
    if (!uploadUrl) {
      throw ApiError.internal('Google Drive did not return an upload session', 'DRIVE_UPLOAD_SESSION_MISSING');
    }
    return { uploadUrl };
  }

  async getFileMetadata({ accessToken, providerFileId }) {
    const res = await fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(providerFileId)}?fields=id,name,mimeType,size,trashed,thumbnailLink,hasThumbnail,videoMediaMetadata(durationMillis,width,height)`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw mapDriveError(res.status, data);
    return data;
  }

  /**
   * Returns authenticated Drive metadata reference (never public URLs or OAuth tokens).
   * Actual authorized streaming/viewing relies on verified Google account access or
   * a documented short-lived server-verified flow.
   */
  /**
   * Build browser->Google access for a file. `ownAccessToken` must be the
   * REQUESTER's own token (never another user's); when null, the caller
   * has granted an anyone-with-link reader permission and the stream URL
   * needs no token.
   */
  async getAuthorizedFileAccess({ accessToken, providerFileId, ownAccessToken = null, linkAccess = false }) {
    const meta = await this.getFileMetadata({ accessToken, providerFileId });
    if (meta.trashed) {
      throw ApiError.notFound('File has been moved to trash on Google Drive', 'DRIVE_FILE_TRASHED');
    }
    const id = encodeURIComponent(meta.id);
    return {
      provider: 'google_drive',
      providerFileId: meta.id,
      fileName: meta.name,
      mimeType: meta.mimeType,
      sizeBytes: Number(meta.size) || 0,
      accessMode: ownAccessToken ? 'own_google_account' : 'anyone_with_link',
      authorizedViewUrl: `https://drive.google.com/file/d/${id}/view`,
      // Direct browser -> Google stream (bytes never pass through our
      // server / Render bandwidth).
      streamUrl: ownAccessToken
        ? `https://www.googleapis.com/drive/v3/files/${id}?alt=media`
        : `https://drive.usercontent.google.com/download?id=${id}&export=download&confirm=t`,
      thumbnailUrl: meta.thumbnailLink
        ? meta.thumbnailLink.replace(/=s\d+$/, '=s640')
        : `https://drive.google.com/thumbnail?id=${id}&sz=w640`,
      durationMillis: Number(meta.videoMediaMetadata?.durationMillis) || 0,
      // Only ever the requester's OWN short-lived token, or null.
      accessToken: ownAccessToken || null,
      isPublic: Boolean(linkAccess),
    };
  }

  /** Anyone-with-the-link reader permission for ONE file (fallback). */
  async shareAnyoneWithLink({ accessToken, providerFileId }) {
    const res = await fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(providerFileId)}/permissions?fields=id,type,role`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'anyone', role: 'reader', allowFileDiscovery: false }),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw mapDriveError(res.status, data);
    // Caller MUST persist permissionId (StorageFile.linkPermissionId) so
    // this anyone-with-link grant can be revoked later.
    return { permissionId: data.id || null, id: data.id || null, role: data.role };
  }

  async shareFile({ accessToken, providerFileId, recipientEmail }) {
    if (!recipientEmail) {
      throw ApiError.badRequest(
        'Recipient does not have a verified Google account email for private Drive sharing',
        null,
        'RECIPIENT_GOOGLE_EMAIL_MISSING'
      );
    }

    const res = await fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(providerFileId)}/permissions?sendNotificationEmail=false&fields=id,type,role`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: 'user',
          role: 'reader',
          emailAddress: recipientEmail,
        }),
      }
    );
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw mapDriveError(res.status, data);

    return { permissionId: data.id, role: data.role };
  }

  async revokeFileAccess({ accessToken, providerFileId, permissionId }) {
    const res = await fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(providerFileId)}/permissions/${encodeURIComponent(permissionId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (!res.ok && res.status !== 404) {
      const data = await res.json().catch(() => ({}));
      throw mapDriveError(res.status, data);
    }
    return { revoked: true };
  }

  /**
   * Revoke the anyone-with-link reader permission on ONE file, using the
   * OWNER's token server-side (never sent to a client). With a saved
   * permissionId this is a single DELETE. Without one (legacy files
   * granted before the id was persisted) it lists the file's permissions
   * and deletes every `type: 'anyone'` grant; per-user shares are left
   * untouched. Already-gone permissions (404) count as revoked.
   */
  async revokeLinkAccess({ accessToken, providerFileId, permissionId = null }) {
    if (permissionId) {
      await this.revokeFileAccess({ accessToken, providerFileId, permissionId });
      return { revoked: true, permissionIds: [permissionId] };
    }
    const res = await fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(providerFileId)}/permissions?fields=permissions(id,type,role)`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (res.status === 404) return { revoked: false, permissionIds: [] };
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw mapDriveError(res.status, data);
    const anyoneIds = (data.permissions || [])
      .filter((p) => p.type === 'anyone' && p.id)
      .map((p) => p.id);
    for (const id of anyoneIds) {
      await this.revokeFileAccess({ accessToken, providerFileId, permissionId: id });
    }
    return { revoked: anyoneIds.length > 0, permissionIds: anyoneIds };
  }

  async deleteFile({ accessToken, providerFileId }) {
    const res = await fetch(
      `${DRIVE_API_BASE}/files/${encodeURIComponent(providerFileId)}`,
      {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${accessToken}` },
      }
    );
    if (!res.ok && res.status !== 404) {
      const data = await res.json().catch(() => ({}));
      throw mapDriveError(res.status, data);
    }
    return { deleted: true };
  }

  async checkStorageAvailability({ accessToken }) {
    const res = await fetch(`${DRIVE_API_BASE}/about?fields=storageQuota,user(emailAddress)`, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw mapDriveError(res.status, data);

    const quota = data.storageQuota || {};
    return {
      emailAddress: data.user?.emailAddress || '',
      limitBytes: quota.limit ? Number(quota.limit) : null,
      usageBytes: quota.usage ? Number(quota.usage) : 0,
      availableBytes:
        quota.limit && quota.usage
          ? Math.max(0, Number(quota.limit) - Number(quota.usage))
          : null,
    };
  }
}
