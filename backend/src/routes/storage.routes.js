import { Router } from 'express';
import { listSupportedProviders } from '../integrations/storage/storageFactory.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { uploadSingleMedia } from '../middlewares/upload.middleware.js';
import { storageService } from '../services/storage.service.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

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

// OAuth callback verifies signed state bound to userId — never exposes tokens to frontend JS
router.get(
  '/google/callback',
  asyncHandler(async (req, res) => {
    const code = String(req.query.code || '');
    const state = String(req.query.state || '');
    if (!code || !state) {
      throw ApiError.badRequest('Missing OAuth code or state parameter');
    }
    const result = await storageService.handleGoogleCallback({ code, state });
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

router.post(
  '/google/disconnect',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await storageService.disconnectGoogle(req.user.id);
    res.json(result);
  })
);

router.post(
  '/files/upload',
  requireAuth,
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
