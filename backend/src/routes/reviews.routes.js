import { Router } from 'express';
import { optionalAuth, requireAuth } from '../middlewares/auth.middleware.js';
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
import { createReviewSchema } from '../validators/social.validator.js';

const router = Router();

router.get(
  '/',
  optionalAuth,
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
    });
    res.status(201).json({ review });
  })
);

router.delete(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const doc = await BookReview.findOne({ _id: req.params.id, deletedAt: null });
    if (!doc) throw ApiError.notFound('Review not found');
    if (String(doc.authorId) !== String(req.user.id)) {
      throw ApiError.forbidden('Only the author can delete this review');
    }
    doc.deletedAt = new Date();
    await doc.save();
    res.json({ deleted: true });
  })
);

export default router;
