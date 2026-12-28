import { z } from 'zod';
import { NOTIFICATION_TYPES } from '../models/Notification.js';

const booleanQuery = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1')
  .optional();

export const notificationListQuerySchema = z.object({
  cursor: z.string().trim().min(1).max(512).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  unreadOnly: booleanQuery,
  unread: booleanQuery,
  isRead: booleanQuery,
  type: z.enum(NOTIFICATION_TYPES).optional(),
});
