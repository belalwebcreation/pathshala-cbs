import { storageService } from '../services/storage.service.js';
import { logger } from '../utils/logger.js';

/** Hourly check; deletes expired own Messenger Drive files per user setting. */
export function startAutoCleanJob() {
  const run = () =>
    storageService.runAutoCleanSweep()
      .then((r) => { if (r.totalDeleted) logger.info(`Auto-clean deleted ${r.totalDeleted} file(s)`); })
      .catch((err) => logger.warn('Auto-clean sweep failed:', err.message));
  const timer = setInterval(run, 60 * 60 * 1000);
  timer.unref?.();
  setTimeout(run, 60 * 1000).unref?.();
  return timer;
}
