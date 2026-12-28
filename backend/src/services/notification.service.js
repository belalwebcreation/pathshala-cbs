import { Notification } from '../models/Notification.js';
import { NotificationPreference } from '../models/NotificationPreference.js';
import { User } from '../models/User.js';
import { UserBlock } from '../models/UserBlock.js';
import { emitToUser } from '../sockets/index.js';
import { logger } from '../utils/logger.js';

/**
 * In-app notifications for feed activity (reaction / comment / reply /
 * mention). Same create + socket 'notification:new' pattern user.service
 * uses for follows. Failures are logged, never thrown: the reaction or
 * comment already succeeded and must not 500 because a notification failed.
 * Self-notifications are skipped, as are recipients who turned the matching
 * preference off.
 */
export async function createNotification({
  recipientId,
  actorId,
  type,
  title,
  body = '',
  link = '',
  prefKey = null,
  dedupeWindowMs = null,
}) {
  try {
    if (!recipientId || String(recipientId) === String(actorId)) return null;
    // Dedupe (e.g. reaction toggle off/on spam): an identical
    // recipient+actor+type+link notification inside the window already
    // told the recipient; don't create another one.
    if (dedupeWindowMs && link) {
      const existing = await Notification.exists({
        recipientId,
        actorId,
        type,
        link,
        createdAt: { $gte: new Date(Date.now() - dedupeWindowMs) },
      });
      if (existing) return null;
    }
    if (prefKey) {
      const prefs = await NotificationPreference.findOne({ userId: recipientId })
        .select(prefKey)
        .lean();
      if (prefs && prefs[prefKey] === false) return null;
    }
    const notification = await Notification.create({
      recipientId,
      actorId,
      type,
      title,
      body: String(body).slice(0, 300),
      link,
    });
    emitToUser(recipientId, 'notification:new', { notification });
    return notification;
  } catch (err) {
    logger.warn('Notification create failed:', err.message);
    return null;
  }
}

export function extractMentions(text) {
  const matches = String(text).match(/@([a-zA-Z0-9._-]{3,30})/g) || [];
  return [...new Set(matches.map((m) => m.slice(1).toLowerCase()))].slice(0, 10);
}

/**
 * Notify @mentioned users (by username). Skips the actor, anyone already
 * notified for this event (excludeIds, e.g. the post/parent author), and
 * anyone in a block relationship with the actor in either direction.
 */
export async function notifyMentions({
  mentions,
  actorId,
  actorName = '',
  link,
  excludeIds = [],
  snippet = '',
}) {
  try {
    const usernames = [...new Set((mentions || []).map((m) => String(m).toLowerCase()))];
    if (!usernames.length) return [];
    const users = await User.find({ username: { $in: usernames }, status: 'active', deletedAt: null })
      .select('_id username')
      .lean();
    const excluded = new Set([String(actorId), ...excludeIds.map(String)]);
    const targets = users.filter((u) => !excluded.has(String(u._id)));
    if (!targets.length) return [];

    const blocks = await UserBlock.find({
      $or: [
        { blockerId: actorId, blockedId: { $in: targets.map((t) => t._id) } },
        { blockedId: actorId, blockerId: { $in: targets.map((t) => t._id) } },
      ],
    })
      .select('blockerId blockedId')
      .lean();
    const blockedIds = new Set(
      blocks.map((b) =>
        String(b.blockerId) === String(actorId) ? String(b.blockedId) : String(b.blockerId)
      )
    );

    const created = await Promise.all(
      targets
        .filter((t) => !blockedIds.has(String(t._id)))
        .map((t) =>
          createNotification({
            recipientId: t._id,
            actorId,
            type: 'mention',
            title: 'আপনাকে উল্লেখ করা হয়েছে / You were mentioned',
            body: snippet || `${actorName} mentioned you`,
            link,
            prefKey: 'inAppComments',
          })
        )
    );
    return created.filter(Boolean);
  } catch (err) {
    logger.warn('Mention notifications failed:', err.message);
    return [];
  }
}
