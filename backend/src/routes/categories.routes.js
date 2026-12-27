import { Router } from 'express';
import { DiscussionCategory } from '../models/DiscussionCategory.js';
import { asyncHandler } from '../utils/asyncHandler.js';

const router = Router();

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const items = await DiscussionCategory.find({ isActive: true })
      .sort({ order: 1, nameEn: 1 })
      .lean();
    res.json({ items });
  })
);

export default router;
