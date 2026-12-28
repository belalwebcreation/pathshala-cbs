import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.middleware.js';
import {
  notificationReadRateLimiter,
  notificationWriteRateLimiter,
} from '../middlewares/rateLimit.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import {
  clearReadNotifications,
  deleteNotification,
  getNotificationPreferences,
  getUnreadCount,
  listNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  markNotificationUnread,
  updateNotificationPreferences,
} from '../services/notification.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { notificationPrefsSchema } from '../validators/messaging.validator.js';
import { notificationListQuerySchema } from '../validators/notification.validator.js';

const router = Router();

router.use(requireAuth);

// Cursor pagination (preferred): ?cursor=&limit=&unreadOnly=true&type=
// Legacy ?page=&limit= keeps working. Items carry populated actorId +
// latestActorIds, groupKey, actorCount and eventCount.
router.get(
  '/',
  notificationReadRateLimiter,
  validate(notificationListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    const { cursor, page, limit, unreadOnly, unread, isRead, type } = req.query;
    const result = await listNotifications(req.user.id, {
      cursor: cursor || null,
      page: page ?? null,
      limit,
      unreadOnly: Boolean(unreadOnly || unread || isRead === false),
      type: type || null,
    });
    res.json(result);
  })
);

// Badge count without fetching the list.
for (const path of ['/unread-count', '/count']) {
  router.get(
    path,
    notificationReadRateLimiter,
    asyncHandler(async (req, res) => {
      res.json(await getUnreadCount(req.user.id));
    })
  );
}

router.get(
  '/preferences',
  notificationReadRateLimiter,
  asyncHandler(async (req, res) => {
    res.json({ preferences: await getNotificationPreferences(req.user.id) });
  })
);

router.patch(
  '/preferences',
  notificationWriteRateLimiter,
  validate(notificationPrefsSchema),
  asyncHandler(async (req, res) => {
    res.json({ preferences: await updateNotificationPreferences(req.user.id, req.body) });
  })
);

router.patch(
  '/read-all',
  notificationWriteRateLimiter,
  asyncHandler(async (req, res) => {
    res.json(await markAllNotificationsRead(req.user.id));
  })
);

// Clear read notifications (both spellings; must precede /:id).
for (const path of ['/read', '/clear-read']) {
  router.delete(
    path,
    notificationWriteRateLimiter,
    asyncHandler(async (req, res) => {
      res.json(await clearReadNotifications(req.user.id));
    })
  );
}

router.patch(
  '/:id/read',
  notificationWriteRateLimiter,
  asyncHandler(async (req, res) => {
    res.json(await markNotificationRead(req.user.id, req.params.id));
  })
);

router.patch(
  '/:id/unread',
  notificationWriteRateLimiter,
  asyncHandler(async (req, res) => {
    res.json(await markNotificationUnread(req.user.id, req.params.id));
  })
);

router.delete(
  '/:id',
  notificationWriteRateLimiter,
  asyncHandler(async (req, res) => {
    res.json(await deleteNotification(req.user.id, req.params.id));
  })
);

export default router;
