import { cleanupExpiredNotifications } from '../services/notification.service.js';
import { logger } from '../utils/logger.js';

/**
 * Daily retention sweep. The TTL index on Notification.expiresAt handles
 * current rows (180d, or 30d after read); this job backfills lastEventAt
 * and deletes legacy rows that predate expiresAt. Same wiring pattern
 * as the auto-clean / orphan-media jobs.
 */
export function startNotificationCleanupJob() {
  const run = () =>
    cleanupExpiredNotifications()
      .then((r) => {
        if (r.backfilled || r.deletedRead || r.deletedOld) {
          logger.info(
            `Notification cleanup: backfilled ${r.backfilled}, deleted ${r.deletedRead} read, ${r.deletedOld} expired`
          );
        }
      })
      .catch((err) => logger.warn('Notification cleanup failed:', err.message));
  const timer = setInterval(run, 24 * 60 * 60 * 1000);
  timer.unref?.();
  setTimeout(run, 3 * 60 * 1000).unref?.();
  return timer;
}
