import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { BookReview } from '../models/BookReview.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { createReviewSchema } from '../validators/social.validator.js';

const router = Router();

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 12));
    const filter = { deletedAt: null };
    if (req.query.genre) filter.genre = String(req.query.genre).toLowerCase();
    if (req.query.q) {
      filter.$text = { $search: String(req.query.q).trim() };
    }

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

    res.json({ items, page, limit, total, hasMore: skip + items.length < total });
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
