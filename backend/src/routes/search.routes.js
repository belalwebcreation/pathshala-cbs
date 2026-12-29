import { Router } from 'express';
import { optionalAuth } from '../middlewares/auth.middleware.js';
import { searchRateLimiter } from '../middlewares/rateLimit.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { BookReview } from '../models/BookReview.js';
import { DiscussionCategory } from '../models/DiscussionCategory.js';
import { Post } from '../models/Post.js';
import { User } from '../models/User.js';
import {
  getBannedAuthorIds,
  getBlockedIds,
  getFollowingIds,
  getVisibleGroupIds,
  groupVisibilityCondition,
  hiddenAuthorConditions,
  isModerator,
  normalizeViewer,
  visibilityCondition,
} from '../services/feedAccess.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { searchQuerySchema } from '../validators/social.validator.js';

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const router = Router();

/**
 * Global search across posts the viewer may see (public for anonymous;
 * members/followers rules, blocks and banned authors apply for members),
 * active members, book reviews, and categories.
 * Never returns private messages or private email addresses.
 *
 * Posts use the MongoDB text index ($text, relevance-ranked) and fall back
 * to a substring regex when $text finds nothing (partial words, Bengali
 * terms the text index tokenizes differently, or a missing index).
 */
router.get(
  '/',
  optionalAuth,
  searchRateLimiter,
  validate(searchQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const raw = String(req.query.q || '').trim().slice(0, 100);
    const limit = req.query.limit;
    if (!raw) {
      return res.json({ query: '', posts: [], members: [], reviews: [], categories: [] });
    }

    const rx = new RegExp(escapeRegex(raw), 'i');
    const viewer = req.user || null;
    const followingIds = viewer ? await getFollowingIds(viewer.id) : [];
    const postConditions = [
      { status: 'published', deletedAt: null },
      visibilityCondition(viewer, followingIds),
      // Private community-group posts never surface in search for
      // non-members (pending/invited/banned included).
      groupVisibilityCondition(await getVisibleGroupIds(viewer)),
      ...(await hiddenAuthorConditions(viewer)),
    ];

    async function searchPosts() {
      try {
        const textResults = await Post.find(
          { $and: [...postConditions, { $text: { $search: raw } }] },
          { score: { $meta: 'textScore' } }
        )
          .populate('authorId', 'fullName username avatarUrl')
          .sort({ score: { $meta: 'textScore' }, createdAt: -1 })
          .limit(limit)
          .lean();
        if (textResults.length) return textResults;
      } catch {
        // Text index unavailable (not built yet): fall through to regex.
      }
      return Post.find({ $and: [...postConditions, { content: rx }] })
        .populate('authorId', 'fullName username avatarUrl')
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean();
    }

    // Members/reviews follow the same block + banned-author rules as
    // posts (reviews route): blocked members never surface, and
    // banned/suspended authors' reviews are hidden from regular
    // viewers (moderators exempt so they can moderate). Members are
    // already status:'active', which excludes banned/suspended.
    const viewerNorm = normalizeViewer(viewer);
    const [blockedIds, bannedIds] = await Promise.all([
      viewerNorm ? getBlockedIds(viewerNorm.id) : Promise.resolve([]),
      isModerator(viewerNorm) ? Promise.resolve([]) : getBannedAuthorIds(),
    ]);
    const hiddenReviewAuthorIds = [...new Set([...blockedIds, ...bannedIds])].filter(
      (id) => !viewerNorm || id !== viewerNorm.id
    );

    const [posts, members, reviews, categories] = await Promise.all([
      searchPosts(),
      User.find({
        status: 'active',
        deletedAt: null,
        ...(blockedIds.length ? { _id: { $nin: blockedIds } } : {}),
        $or: [{ fullName: rx }, { username: rx }],
      })
        .select('fullName username avatarUrl bio role stats')
        .limit(limit)
        .lean(),
      BookReview.find({
        deletedAt: null,
        ...(hiddenReviewAuthorIds.length
          ? { authorId: { $nin: hiddenReviewAuthorIds } }
          : {}),
        $or: [{ bookTitle: rx }, { bookAuthor: rx }],
      })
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
