import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { Notification } from '../models/Notification.js';
import { NotificationPreference } from '../models/NotificationPreference.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { notificationPrefsSchema } from '../validators/messaging.validator.js';

const router = Router();

router.use(requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const page = Math.max(1, Number(req.query.page) || 1);
    const limit = Math.min(50, Math.max(1, Number(req.query.limit) || 20));
    const filter = { recipientId: req.user.id };
    if (req.query.unreadOnly === 'true') filter.isRead = false;

    const skip = (page - 1) * limit;
    const [items, total, unreadCount] = await Promise.all([
      Notification.find(filter)
        .populate('actorId', 'fullName username avatarUrl')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Notification.countDocuments(filter),
      Notification.countDocuments({ recipientId: req.user.id, isRead: false }),
    ]);

    res.json({ items, page, limit, total, unreadCount, hasMore: skip + items.length < total });
  })
);

router.patch(
  '/read-all',
  asyncHandler(async (req, res) => {
    await Notification.updateMany(
      { recipientId: req.user.id, isRead: false },
      { $set: { isRead: true, readAt: new Date() } }
    );
    res.json({ markedAllRead: true });
  })
);

router.patch(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const updated = await Notification.findOneAndUpdate(
      { _id: req.params.id, recipientId: req.user.id },
      { $set: { isRead: true, readAt: new Date() } },
      { new: true }
    ).lean();
    if (!updated) throw ApiError.notFound('Notification not found');
    res.json({ notification: updated });
  })
);

router.get(
  '/preferences',
  asyncHandler(async (req, res) => {
    const prefs = await NotificationPreference.findOne({ userId: req.user.id }).lean();
    res.json({
      preferences: prefs || {
        inAppReactions: true,
        inAppComments: true,
        inAppMessages: true,
        inAppAnnouncements: true,
        emailDigest: false,
      },
    });
  })
);

router.patch(
  '/preferences',
  validate(notificationPrefsSchema),
  asyncHandler(async (req, res) => {
    const prefs = await NotificationPreference.findOneAndUpdate(
      { userId: req.user.id },
      { $set: req.body },
      { upsert: true, new: true }
    ).lean();
    res.json({ preferences: prefs });
  })
);

export default router;
