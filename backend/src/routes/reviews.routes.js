import { Router } from 'express';
import { cloudinaryProvider } from '../integrations/storage/CloudinaryStorageProvider.js';
import { optionalAuth, requireAuth } from '../middlewares/auth.middleware.js';
import { uploadRateLimiter } from '../middlewares/rateLimit.middleware.js';
import { uploadProfileImage } from '../middlewares/upload.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { BookReview } from '../models/BookReview.js';
import {
  getBannedAuthorIds,
  getBlockedIds,
  isModerator,
  normalizeViewer,
} from '../services/feedAccess.service.js';
import { userService } from '../services/user.service.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  createReviewSchema,
  postIdParamsSchema,
  reviewsQuerySchema,
} from '../validators/social.validator.js';

const router = Router();

router.get(
  '/',
  optionalAuth,
  validate(reviewsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));

    // ?authorId=<id|username> is one member's reviews — same
    // privacy/block/banned rules and cursor pagination as
    // GET /users/:id/reviews.
    if (req.query.authorId) {
      const result = await userService.listUserReviews(
        String(req.query.authorId),
        req.user || null,
        {
          cursor: req.query.cursor ? String(req.query.cursor) : null,
          page,
          limit,
          genre: req.query.genre ? String(req.query.genre) : '',
        }
      );
      return res.json(result);
    }

    const filter = { deletedAt: null };
    if (req.query.genre) filter.genre = String(req.query.genre).toLowerCase();
    if (req.query.q) {
      filter.$text = { $search: String(req.query.q).trim() };
    }
    // Hide reviews by banned/suspended authors (moderators exempt) and
    // by members in a block relationship with the viewer.
    const viewer = normalizeViewer(req.user || null);
    const [bannedIds, blockedIds] = await Promise.all([
      isModerator(viewer) ? Promise.resolve([]) : getBannedAuthorIds(),
      viewer ? getBlockedIds(viewer.id) : Promise.resolve([]),
    ]);
    const hiddenIds = [...new Set([...bannedIds, ...blockedIds])].filter(
      (id) => !viewer || id !== viewer.id
    );
    if (hiddenIds.length) filter.authorId = { $nin: hiddenIds };

    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      BookReview.find(filter)
        .populate('authorId', 'fullName username avatarUrl')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      BookReview.countDocuments(filter),
    ]);

    return res.json({ items, page, limit, total, hasMore: skip + items.length < total });
  })
);

// Book cover upload -> Cloudinary (pathshala-cbs/reviews), served
// from its CDN. Returns { coverUrl, coverPublicId } for the create
// call; deleting the review destroys the image.
router.post(
  '/cover',
  requireAuth,
  uploadRateLimiter,
  uploadProfileImage,
  asyncHandler(async (req, res) => {
    const file = Array.isArray(req.files) ? req.files[0] : req.file;
    if (!file?.buffer?.length) {
      throw ApiError.badRequest('Choose a cover image to upload', null, 'EMPTY_FILE');
    }
    const uploaded = await cloudinaryProvider.uploadFile({
      buffer: file.buffer,
      folder: 'pathshala-cbs/reviews',
      transformation: [{ width: 600, height: 900, crop: 'limit' }],
    });
    res.status(201).json({
      coverUrl: uploaded.url,
      coverPublicId: uploaded.publicId,
    });
  })
);

router.post(
  '/',
  requireAuth,
  validate(createReviewSchema),
  asyncHandler(async (req, res) => {
    const review = await BookReview.create({
      authorId: req.user.id,
      bookTitle: req.body.bookTitle,
      bookAuthor: req.body.bookAuthor,
      genre: req.body.genre,
      rating: req.body.rating,
      review: req.body.review,
      readingExperience: req.body.readingExperience,
      coverUrl: req.body.coverUrl || '',
      // Only keep the publicId when it matches the stored URL, so a
      // client cannot register someone else's image for deletion.
      coverPublicId:
        req.body.coverPublicId &&
        String(req.body.coverUrl || '').includes(req.body.coverPublicId)
          ? req.body.coverPublicId
          : '',
    });
    res.status(201).json({ review });
  })
);

router.delete(
  '/:id',
  requireAuth,
  validate(postIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const doc = await BookReview.findOne({ _id: req.params.id, deletedAt: null }).select('+coverPublicId');
    if (!doc) throw ApiError.notFound('Review not found');
    if (String(doc.authorId) !== String(req.user.id)) {
      throw ApiError.forbidden('Only the author can delete this review');
    }
    doc.deletedAt = new Date();
    await doc.save();
    // Guarded to the reviews folder: a legacy/foreign publicId must
    // never destroy someone else's image.
    if (/^pathshala-cbs\/reviews\/[A-Za-z0-9_\/-]+$/.test(doc.coverPublicId || '')) {
      await cloudinaryProvider
        .deleteFile({ publicId: doc.coverPublicId })
        .catch(() => {});
    }
    res.json({ deleted: true });
  })
);

export default router;
