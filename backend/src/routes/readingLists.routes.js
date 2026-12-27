import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { ReadingList } from '../models/ReadingList.js';
import { ReadingListItem } from '../models/ReadingListItem.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  moveReadingListItemSchema,
  readingListItemSchema,
} from '../validators/social.validator.js';

const router = Router();

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const items = await ReadingListItem.find({ ownerId: req.user.id })
      .sort({ createdAt: -1 })
      .lean();
    res.json({ items });
  })
);

router.post(
  '/items',
  requireAuth,
  validate(readingListItemSchema),
  asyncHandler(async (req, res) => {
    const list = await ReadingList.findOneAndUpdate(
      { ownerId: req.user.id, shelf: req.body.shelf },
      { $setOnInsert: { ownerId: req.user.id, shelf: req.body.shelf, isPublic: true } },
      { upsert: true, new: true }
    );
    const item = await ReadingListItem.create({
      listId: list._id,
      ownerId: req.user.id,
      shelf: req.body.shelf,
      title: req.body.title,
      author: req.body.author,
      genre: req.body.genre,
    });
    res.status(201).json({ item });
  })
);

router.patch(
  '/items/:id',
  requireAuth,
  validate(moveReadingListItemSchema),
  asyncHandler(async (req, res) => {
    const item = await ReadingListItem.findOne({ _id: req.params.id });
    if (!item) throw ApiError.notFound('Reading list item not found');
    if (String(item.ownerId) !== String(req.user.id)) {
      throw ApiError.forbidden('You do not own this reading list item');
    }
    const list = await ReadingList.findOneAndUpdate(
      { ownerId: req.user.id, shelf: req.body.shelf },
      { $setOnInsert: { ownerId: req.user.id, shelf: req.body.shelf, isPublic: true } },
      { upsert: true, new: true }
    );
    item.shelf = req.body.shelf;
    item.listId = list._id;
    await item.save();
    res.json({ item });
  })
);

router.delete(
  '/items/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const item = await ReadingListItem.findOne({ _id: req.params.id });
    if (!item) throw ApiError.notFound('Reading list item not found');
    if (String(item.ownerId) !== String(req.user.id)) {
      throw ApiError.forbidden('You do not own this reading list item');
    }
    await item.deleteOne();
    res.json({ deleted: true });
  })
);

export default router;
