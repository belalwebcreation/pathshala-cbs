import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { messageRateLimiter, searchRateLimiter, uploadRateLimiter } from '../middlewares/rateLimit.middleware.js';
import { uploadProfileImage } from '../middlewares/upload.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { messagingService } from '../services/messaging.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  conversationFlagsSchema,
  createDirectConversationSchema,
  groupPhotoSchema,
  sendMessageSchema,
} from '../validators/messaging.validator.js';

const router = Router();

router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const result = await messagingService.listConversations(req.user.id, { page, limit });
    res.json(result);
  })
);

router.get(
  '/mutual-members',
  asyncHandler(async (req, res) => {
    res.json(await messagingService.listMutualMembers(req.user.id));
  })
);

router.post(
  '/',
  validate(createDirectConversationSchema),
  asyncHandler(async (req, res) => {
    const conversation = await messagingService.getOrCreateDirect(
      req.user.id,
      req.body.recipientId
    );
    res.status(201).json({ conversation });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const result = await messagingService.getConversationDetail(req.params.id, req.user.id);
    res.json(result);
  })
);

router.patch(
  '/:id/flags',
  validate(conversationFlagsSchema),
  asyncHandler(async (req, res) => {
    const membership = await messagingService.updateFlags(req.params.id, req.user.id, req.body);
    res.json({ membership });
  })
);

router.get(
  '/:id/messages',
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 30));
    const result = await messagingService.listMessages(req.params.id, req.user.id, { page, limit, before: req.query.before || null });
    res.json(result);
  })
);

router.get(
  '/:id/attachments',
  asyncHandler(async (req, res) => {
    const result = await messagingService.listConversationAttachments(req.params.id, req.user.id, {
      kind: String(req.query.kind || 'media'),
      limit: Math.min(100, Math.max(1, Number(req.query.limit) || 60)),
    });
    res.json(result);
  })
);

// In-chat search: GET /conversations/:id/messages/search?q=&limit=&before=
router.get(
  '/:id/messages/search',
  searchRateLimiter,
  asyncHandler(async (req, res) => {
    const result = await messagingService.searchMessages(req.params.id, req.user.id, {
      q: String(req.query.q || ''),
      limit: Math.min(50, Math.max(1, Number(req.query.limit) || 30)),
      before: req.query.before || null,
    });
    res.json(result);
  })
);

router.post(
  '/:id/messages',
  messageRateLimiter,
  validate(sendMessageSchema),
  asyncHandler(async (req, res) => {
    const message = await messagingService.sendMessage(req.params.id, req.user.id, req.body);
    res.status(201).json({ message });
  })
);

export default router;

// Group photo alias (same handler as PATCH /groups/:id/photo).
router.patch(
  '/:id/photo',
  uploadRateLimiter,
  uploadProfileImage,
  asyncHandler(async (req, res) => {
    const file = req.files?.[0] || null;
    let avatarUrl;
    if (!file) {
      const parsed = groupPhotoSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Validation failed',
          code: 'VALIDATION_ERROR',
          details: parsed.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        });
      }
      avatarUrl = parsed.data.avatarUrl;
    }
    const group = await messagingService.updateGroupPhoto(req.params.id, req.user.id, {
      file,
      avatarUrl,
    });
    return res.json({ group });
  })
);
