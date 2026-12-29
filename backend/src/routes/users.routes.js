import { Router } from 'express';
import { ADMIN_ROLES } from '../constants/index.js';
import { optionalAuth, requireAuth } from '../middlewares/auth.middleware.js';
import {
  uploadRateLimiter,
  usernameCheckRateLimiter,
} from '../middlewares/rateLimit.middleware.js';
import { requireRoles } from '../middlewares/rbac.middleware.js';
import { uploadProfileImage } from '../middlewares/upload.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { commentService } from '../services/comment.service.js';
import { userService } from '../services/user.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  checkUsernameQuerySchema,
  commentsQuerySchema,
  profileListQuerySchema,
  profileMediaKindParamsSchema,
  readingPartnersQuerySchema,
  updateProfileSchema,
  updateUserSettingsSchema,
  userReadingListsQuerySchema,
  userReviewsQuerySchema,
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
      viewer: req.user || null,
    });
    res.json(result);
  })
);

// Reading-partner suggestions; must precede GET /:id.
router.get(
  '/reading-partners',
  requireAuth,
  validate(readingPartnersQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await userService.listReadingPartners(req.user.id, req.query));
  })
);

// Must precede GET /:id so "check-username" is not read as a username.
router.get(
  '/check-username',
  optionalAuth,
  usernameCheckRateLimiter,
  validate(checkUsernameQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const result = await userService.checkUsername(req.query.username, req.user || null);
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

// Avatar/cover upload: multipart, one image file (any field name) plus
// kind=avatar|cover. Stored on Cloudinary and served from its CDN —
// never proxied through this backend. Replacing/removing deletes the
// previous Cloudinary image.
router.post(
  '/profile/media',
  requireAuth,
  uploadRateLimiter,
  uploadProfileImage,
  asyncHandler(async (req, res) => {
    const kind = String(req.body?.kind || req.body?.type || '').trim().toLowerCase();
    const file = Array.isArray(req.files) ? req.files[0] : req.file;
    const result = await userService.uploadProfileMedia(req.user.id, file, kind);
    res.status(201).json(result);
  })
);

router.delete(
  '/profile/media/:kind',
  requireAuth,
  validate(profileMediaKindParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const result = await userService.removeProfileMedia(req.user.id, req.params.kind);
    res.json(result);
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

// Profile sub-resources: privacy/block/banned rules and cursor
// pagination live in userService. :id may be a username.
router.get(
  '/:id/reading-lists',
  optionalAuth,
  validate(userReadingListsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const result = await userService.listUserReadingLists(req.params.id, req.user || null, {
      cursor: req.query.cursor || null,
      page: req.query.page,
      limit: req.query.limit,
      shelf: req.query.shelf || '',
    });
    res.json(result);
  })
);

router.get(
  '/:id/reviews',
  optionalAuth,
  validate(userReviewsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const result = await userService.listUserReviews(req.params.id, req.user || null, {
      cursor: req.query.cursor || null,
      page: req.query.page,
      limit: req.query.limit,
      genre: req.query.genre || '',
    });
    res.json(result);
  })
);

router.get(
  '/:id/followers',
  optionalAuth,
  validate(profileListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const result = await userService.listFollowRelations(req.params.id, req.user || null, {
      relation: 'followers',
      cursor: req.query.cursor || null,
      page: req.query.page,
      limit: req.query.limit,
    });
    res.json(result);
  })
);

router.get(
  '/:id/following',
  optionalAuth,
  validate(profileListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const result = await userService.listFollowRelations(req.params.id, req.user || null, {
      relation: 'following',
      cursor: req.query.cursor || null,
      page: req.query.page,
      limit: req.query.limit,
    });
    res.json(result);
  })
);

router.get(
  '/:id',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const user = await userService.getPublicProfile(req.params.id, req.user || null);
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
    const result = await userService.toggleBlock(req.user.id, req.params.id);
    res.status(result.blocked ? 201 : 200).json(result);
  })
);

export default router;
