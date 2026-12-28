import { Router } from 'express';
import { optionalAuth, requireAuth } from '../middlewares/auth.middleware.js';
import { requireRoles } from '../middlewares/rbac.middleware.js';
import { ADMIN_ROLES } from '../constants/index.js';
import { validate } from '../middlewares/validate.middleware.js';
import { Follow } from '../models/Follow.js';
import { UserBlock } from '../models/UserBlock.js';
import { commentService } from '../services/comment.service.js';
import { userService } from '../services/user.service.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  commentsQuerySchema,
  updateProfileSchema,
  updateUserSettingsSchema,
} from '../validators/social.validator.js';

const router = Router();

router.get(
  '/',
  requireAuth,
  requireRoles(...ADMIN_ROLES),
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));
    const result = await userService.listMembers({
      q: String(req.query.q || ''),
      interest: String(req.query.interest || ''),
      genre: String(req.query.genre || ''),
      sort: String(req.query.sort || 'recent'),
      page,
      limit,
      viewerId: req.user?.id || null,
    });
    res.json(result);
  })
);

router.patch(
  '/profile',
  requireAuth,
  validate(updateProfileSchema),
  asyncHandler(async (req, res) => {
    const user = await userService.updateOwnProfile(req.user.id, req.body);
    res.json({ user });
  })
);

router.patch(
  '/settings',
  requireAuth,
  validate(updateUserSettingsSchema),
  asyncHandler(async (req, res) => {
    const privacy = await userService.updateSettings(req.user.id, req.body);
    res.json({ privacy });
  })
);

// One author's comments, newest first; visibility/block rules live in
// commentService.listByAuthor. :id may be a username, like the profile.
router.get(
  '/:id/comments',
  optionalAuth,
  validate(commentsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const result = await commentService.listByAuthor(req.params.id, {
      page: req.query.page,
      limit: req.query.limit,
      cursor: req.query.cursor || null,
      viewer: req.user || null,
    });
    res.json(result);
  })
);

router.get(
  '/:id',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const user = await userService.getPublicProfile(req.params.id, req.user?.id || null);
    res.json({ user });
  })
);

router.post(
  '/:id/follow',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await userService.toggleFollow(req.user.id, req.params.id);
    res.json(result);
  })
);

router.post(
  '/:id/block',
  requireAuth,
  asyncHandler(async (req, res) => {
    const targetId = req.params.id;
    if (String(req.user.id) === String(targetId)) {
      throw ApiError.badRequest('You cannot block yourself');
    }
    const removed = await UserBlock.findOneAndDelete({
      blockerId: req.user.id,
      blockedId: targetId,
    });
    if (removed) {
      return res.json({ blocked: false });
    }
    await UserBlock.create({ blockerId: req.user.id, blockedId: targetId });
    await Follow.deleteMany({
      $or: [
        { followerId: req.user.id, followingId: targetId },
        { followerId: targetId, followingId: req.user.id },
      ],
    });
    import('../services/storage.service.js')
      .then((m) => m.storageService?.revokeLinkAccessBetweenUsers?.(req.user.id, targetId))
      .catch(() => {});
    return res.status(201).json({ blocked: true });
  })
);

export default router;
