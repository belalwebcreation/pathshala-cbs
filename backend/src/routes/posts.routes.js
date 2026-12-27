import { Router } from 'express';
import { optionalAuth, requireAuth } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { uploadPostImages } from '../middlewares/upload.middleware.js';
import { commentService } from '../services/comment.service.js';
import { postService } from '../services/post.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  createCommentSchema,
  createPostSchema,
  reactionSchema,
  updatePostSchema,
} from '../validators/social.validator.js';

const router = Router();

router.get(
  '/',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));
    const result = await postService.listFeed({
      viewerId: req.user?.id || null,
      category: String(req.query.category || ''),
      postType: String(req.query.postType || ''),
      feed: String(req.query.feed || 'all'),
      page,
      limit,
    });
    res.json(result);
  })
);

// News feed post photos -> Cloudinary (messaging attachments stay on Google Drive)
router.post(
  '/media',
  requireAuth,
  uploadPostImages,
  asyncHandler(async (req, res) => {
    const media = await postService.uploadPostMedia(req.files);
    res.status(201).json({ media });
  })
);

router.post(
  '/',
  requireAuth,
  validate(createPostSchema),
  asyncHandler(async (req, res) => {
    const post = await postService.createPost(req.user.id, req.body);
    res.status(201).json({ post });
  })
);

router.get(
  '/:id',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const post = await postService.getPostById(req.params.id, req.user?.id || null);
    res.json({ post });
  })
);

router.patch(
  '/:id',
  requireAuth,
  validate(updatePostSchema),
  asyncHandler(async (req, res) => {
    const post = await postService.updatePost(req.params.id, req.user, req.body);
    res.json({ post });
  })
);

router.delete(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await postService.deletePost(req.params.id, req.user);
    res.json(result);
  })
);

router.post(
  '/:id/pin',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await postService.togglePin(req.params.id, req.user);
    res.json(result);
  })
);

router.post(
  '/:id/reactions',
  requireAuth,
  validate(reactionSchema),
  asyncHandler(async (req, res) => {
    const result = await postService.toggleReaction(req.params.id, req.user.id, req.body.type);
    res.json(result);
  })
);

router.post(
  '/:id/bookmark',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = await postService.toggleBookmark(req.params.id, req.user.id);
    res.json(result);
  })
);

// Post comments
router.get(
  '/:id/comments',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const result = await commentService.listByPost(req.params.id, { page, limit, viewerId: req.user?.id || null });
    res.json(result);
  })
);

router.post(
  '/:id/comments',
  requireAuth,
  validate(createCommentSchema),
  asyncHandler(async (req, res) => {
    const comment = await commentService.createComment(req.params.id, req.user.id, req.body.content);
    res.status(201).json({ comment });
  })
);

export default router;
