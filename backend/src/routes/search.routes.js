import { Router } from 'express';
import { BookReview } from '../models/BookReview.js';
import { DiscussionCategory } from '../models/DiscussionCategory.js';
import { Post } from '../models/Post.js';
import { User } from '../models/User.js';
import { asyncHandler } from '../utils/asyncHandler.js';

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const router = Router();

/**
 * Global search across public posts, active members, book reviews, and categories.
 * Never returns private messages or private email addresses.
 */
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const raw = String(req.query.q || '').trim().slice(0, 100);
    const limit = Math.min(20, Math.max(1, Number(req.query.limit) || 8));
    if (!raw) {
      return res.json({ query: '', posts: [], members: [], reviews: [], categories: [] });
    }

    const rx = new RegExp(escapeRegex(raw), 'i');

    const [posts, members, reviews, categories] = await Promise.all([
      Post.find({ status: 'published', visibility: 'public', deletedAt: null, content: rx })
        .populate('authorId', 'fullName username avatarUrl')
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),
      User.find({ status: 'active', deletedAt: null, $or: [{ fullName: rx }, { username: rx }] })
        .select('fullName username avatarUrl bio role stats')
        .limit(limit)
        .lean(),
      BookReview.find({ deletedAt: null, $or: [{ bookTitle: rx }, { bookAuthor: rx }] })
        .populate('authorId', 'fullName username avatarUrl')
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),
      DiscussionCategory.find({ isActive: true, $or: [{ nameBn: rx }, { nameEn: rx }] })
        .limit(limit)
        .lean(),
    ]);

    return res.json({ query: raw, posts, members, reviews, categories });
  })
);

export default router;
