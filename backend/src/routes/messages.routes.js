import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { reactionRateLimiter } from '../middlewares/rateLimit.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { messagingService } from '../services/messaging.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  editMessageSchema,
  messageReactionSchema,
} from '../validators/messaging.validator.js';

const router = Router();

router.use(requireAuth);

router.patch(
  '/:id',
  validate(editMessageSchema),
  asyncHandler(async (req, res) => {
    const message = await messagingService.editMessage(
      req.params.id,
      req.user.id,
      req.body.content
    );
    res.json({ message });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const forEveryone = req.query.scope === 'all';
    const result = await messagingService.deleteMessage(req.params.id, req.user.id, {
      forEveryone,
    });
    res.json(result);
  })
);

router.post(
  '/:id/reactions',
  reactionRateLimiter,
  validate(messageReactionSchema),
  asyncHandler(async (req, res) => {
    const result = await messagingService.toggleReaction(
      req.params.id,
      req.user.id,
      req.body.emoji
    );
    res.json(result);
  })
);

router.patch(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const result = await messagingService.markRead(req.params.id, req.user.id);
    res.json(result);
  })
);

export default router;
