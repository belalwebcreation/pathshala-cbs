import { Router } from 'express';
import { optionalAuth, requireAuth } from '../middlewares/auth.middleware.js';
import {
  commentRateLimiter,
  postCreateRateLimiter,
  reactionRateLimiter,
  uploadRateLimiter,
} from '../middlewares/rateLimit.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { uploadPostImages } from '../middlewares/upload.middleware.js';
import { commentService } from '../services/comment.service.js';
import { postService } from '../services/post.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  commentsQuerySchema,
  createCommentSchema,
  createPostSchema,
  feedQuerySchema,
  postIdParamsSchema,
  reactionSchema,
  reactionsQuerySchema,
  updatePostSchema,
} from '../validators/social.validator.js';

const router = Router();

router.get(
  '/',
  optionalAuth,
  validate(feedQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const result = await postService.listFeed({
      viewer: req.user || null,
      category: req.query.category || '',
      postType: req.query.postType || '',
      feed: req.query.feed,
      authorId: req.query.authorId || '',
      cursor: req.query.cursor || null,
      page: req.query.page,
      limit: req.query.limit,
    });
    res.json(result);
  })
);

// News feed post photos -> Cloudinary (messaging attachments stay on Google Drive).
// Uploads are recorded as unattached PostMedia owned by the uploader.
router.post(
  '/media',
  requireAuth,
  uploadRateLimiter,
  uploadPostImages,
  asyncHandler(async (req, res) => {
    const media = await postService.uploadPostMedia(req.files, req.user.id);
    res.status(201).json({ media });
  })
);

router.post(
  '/',
  requireAuth,
  postCreateRateLimiter,
  validate(createPostSchema),
  asyncHandler(async (req, res) => {
    const post = await postService.createPost(req.user.id, req.body, req.user);
    res.status(201).json({ post });
  })
);

router.get(
  '/:id',
  optionalAuth,
  validate(postIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const post = await postService.getPostById(req.params.id, req.user || null);
    res.json({ post });
  })
);

router.patch(
  '/:id',
  requireAuth,
  validate(postIdParamsSchema, 'params'),
  validate(updatePostSchema),
  asyncHandler(async (req, res) => {
    const post = await postService.updatePost(req.params.id, req.user, req.body);
    res.json({ post });
  })
);

router.delete(
  '/:id',
  requireAuth,
  validate(postIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const result = await postService.deletePost(req.params.id, req.user);
    res.json(result);
  })
);

router.post(
  '/:id/pin',
  requireAuth,
  validate(postIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const result = await postService.togglePin(req.params.id, req.user);
    res.json(result);
  })
);

router.get(
  '/:id/reactions',
  optionalAuth,
  validate(postIdParamsSchema, 'params'),
  validate(reactionsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const result = await postService.listReactions(req.params.id, req.user || null, {
      cursor: req.query.cursor || null,
      limit: req.query.limit,
      type: req.query.type || '',
    });
    res.json(result);
  })
);

router.post(
  '/:id/reactions',
  requireAuth,
  reactionRateLimiter,
  validate(postIdParamsSchema, 'params'),
  validate(reactionSchema),
  asyncHandler(async (req, res) => {
    const result = await postService.toggleReaction(req.params.id, req.user, req.body.type);
    res.json(result);
  })
);

router.post(
  '/:id/bookmark',
  requireAuth,
  validate(postIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const result = await postService.toggleBookmark(req.params.id, req.user);
    res.json(result);
  })
);

router.post(
  '/:id/share',
  requireAuth,
  reactionRateLimiter,
  validate(postIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const result = await postService.sharePost(req.params.id, req.user);
    res.json(result);
  })
);

// Post comments
router.get(
  '/:id/comments',
  optionalAuth,
  validate(postIdParamsSchema, 'params'),
  validate(commentsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const result = await commentService.listByPost(req.params.id, {
      page: req.query.page,
      limit: req.query.limit,
      cursor: req.query.cursor || null,
      viewer: req.user || null,
    });
    res.json(result);
  })
);

router.post(
  '/:id/comments',
  requireAuth,
  commentRateLimiter,
  validate(postIdParamsSchema, 'params'),
  validate(createCommentSchema),
  asyncHandler(async (req, res) => {
    const comment = await commentService.createComment(req.params.id, req.user, req.body.content);
    res.status(201).json({ comment });
  })
);

export default router;
