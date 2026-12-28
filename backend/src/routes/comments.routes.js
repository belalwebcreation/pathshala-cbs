import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.middleware.js';
import {
  commentRateLimiter,
  reactionRateLimiter,
} from '../middlewares/rateLimit.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { commentService } from '../services/comment.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  createCommentSchema,
  postIdParamsSchema,
  reactionSchema,
} from '../validators/social.validator.js';

const router = Router();

router.patch(
  '/:id',
  requireAuth,
  validate(postIdParamsSchema, 'params'),
  validate(createCommentSchema),
  asyncHandler(async (req, res) => {
    const comment = await commentService.updateComment(req.params.id, req.user, req.body.content);
    res.json({ comment });
  })
);

router.delete(
  '/:id',
  requireAuth,
  validate(postIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const result = await commentService.deleteComment(req.params.id, req.user);
    res.json(result);
  })
);

router.post(
  '/:id/replies',
  requireAuth,
  commentRateLimiter,
  validate(postIdParamsSchema, 'params'),
  validate(createCommentSchema),
  asyncHandler(async (req, res) => {
    const reply = await commentService.createReply(req.params.id, req.user, req.body.content);
    res.status(201).json({ reply });
  })
);

router.post(
  '/:id/reactions',
  requireAuth,
  reactionRateLimiter,
  validate(postIdParamsSchema, 'params'),
  validate(reactionSchema),
  asyncHandler(async (req, res) => {
    const result = await commentService.toggleReaction(req.params.id, req.user, req.body.type);
    res.json(result);
  })
);

export default router;
