import { Router } from 'express';
import { listSupportedProviders } from '../integrations/storage/storageFactory.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { uploadSingleMedia } from '../middlewares/upload.middleware.js';
import { storageAccessRateLimiter, storageCompleteRateLimiter, uploadRateLimiter } from '../middlewares/rateLimit.middleware.js';
import { storageService } from '../services/storage.service.js';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function storageSettingsUrl(status) {
  const origin = (env.clientOrigins[0] || 'http://localhost:5173').replace(/\/+$/, '');
  return `${origin}/settings/storage?drive=${status}`;
}

function storageFinalizeUrl(code, state) {
  const origin = (env.clientOrigins[0] || 'http://localhost:5173').replace(/\/+$/, '');
  // Fragment, not query: fragments are never sent to servers or written
  // to access logs, and the frontend clears it before finalizing.
  const fragment = new URLSearchParams({ drive_code: code, drive_state: state });
  return `${origin}/settings/storage#${fragment.toString()}`;
}

const router = Router();

router.get('/providers', (_req, res) => {
  res.json({ providers: listSupportedProviders() });
});

router.get(
  '/google/connect',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = storageService.createGoogleConnectUrl(req.user.id);
    res.json(result);
  })
);

// OAuth callback NEVER saves the connection by itself: the signed
// state alone cannot prove who clicked Allow in the browser. It only
// hands code+state to the frontend (URL fragment), which finalizes
// while signed in; the server then requires state user == signed-in
// user. Browser flow always redirects, never raw JSON.
router.get('/google/callback', async (req, res) => {
  const code = String(req.query.code || '');
  const state = String(req.query.state || '');
  if (req.query.error || !code || !state) {
    return res.redirect(storageSettingsUrl('error'));
  }
  return res.redirect(storageFinalizeUrl(code, state));
});

router.post(
  '/google/finalize',
  requireAuth,
  asyncHandler(async (req, res) => {
    const code = String(req.body?.code || '');
    const state = String(req.body?.state || '');
    if (!code || !state) {
      throw ApiError.badRequest('Drive connection code is missing', null, 'DRIVE_FINALIZE_MISSING');
    }
    const result = await storageService.finalizeGoogleConnect({
      userId: req.user.id,
      code,
      state,
    });
    res.json(result);
  })
);

router.get(
  '/google/status',
  requireAuth,
  asyncHandler(async (req, res) => {
    const status = await storageService.getGoogleStatus(req.user.id);
    res.json(status);
  })
);

router.get('/auto-clean', requireAuth, asyncHandler(async (req, res) => {
  res.json(await storageService.getAutoClean(req.user.id));
}));

router.patch('/auto-clean', requireAuth, asyncHandler(async (req, res) => {
  res.json(await storageService.updateAutoClean(req.user.id, String(req.body.mode || '')));
}));

router.post('/auto-clean/run', requireAuth, asyncHandler(async (req, res) => {
  res.json(await storageService.cleanOwnMessengerFiles(req.user.id));
}));

router.post(
  '/google/disconnect',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await storageService.disconnectGoogle(req.user.id);
    res.json(result);
  })
);

// Direct browser -> Google Drive upload: server issues only a
// pre-authorized resumable session URL (no file bytes, no bandwidth).
router.post(
  '/files/direct/init',
  requireAuth,
  uploadRateLimiter,
  asyncHandler(async (req, res) => {
    const conversationId = String(req.body.conversationId || '');
    if (!/^[0-9a-fA-F]{24}$/.test(conversationId)) {
      throw ApiError.badRequest('Valid conversationId is required');
    }
    const result = await storageService.initDirectUpload({
      userId: req.user.id,
      conversationId,
      fileName: String(req.body.fileName || ''),
      mimeType: String(req.body.mimeType || ''),
      sizeBytes: Number(req.body.sizeBytes),
      origin: req.headers.origin,
    });
    res.json(result);
  })
);

router.post(
  '/files/direct/complete',
  requireAuth,
  storageCompleteRateLimiter,
  asyncHandler(async (req, res) => {
    const conversationId = String(req.body.conversationId || '');
    if (!/^[0-9a-fA-F]{24}$/.test(conversationId)) {
      throw ApiError.badRequest('Valid conversationId is required');
    }
    const result = await storageService.completeDirectUpload({
      userId: req.user.id,
      conversationId,
      providerFileId: String(req.body.providerFileId || ''),
      durationSeconds: req.body.durationSeconds != null ? Number(req.body.durationSeconds) : null,
    });
    res.status(201).json(result);
  })
);

router.post(
  '/files/upload',
  requireAuth,
  uploadRateLimiter,
  uploadSingleMedia,
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw ApiError.badRequest('No media file provided');
    }
    const conversationId = String(req.body.conversationId || '');
    if (!/^[0-9a-fA-F]{24}$/.test(conversationId)) {
      throw ApiError.badRequest('Valid conversationId is required');
    }
    const result = await storageService.uploadConversationMedia({
      userId: req.user.id,
      conversationId,
      file: req.file,
    });
    res.status(201).json(result);
  })
);

router.get(
  '/files/:id/access',
  requireAuth,
  storageAccessRateLimiter,
  asyncHandler(async (req, res) => {
    const access = await storageService.getAuthorizedFileAccess({
      fileId: req.params.id,
      requesterId: req.user.id,
    });
    res.json(access);
  })
);

router.delete(
  '/files/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await storageService.safeDeleteFile({
      fileId: req.params.id,
      requesterId: req.user.id,
    });
    res.json(result);
  })
);

export default router;
