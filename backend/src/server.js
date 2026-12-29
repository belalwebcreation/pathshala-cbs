import http from 'node:http';
import { connectDatabase, disconnectDatabase } from './config/db.js';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { initSocketServer } from './sockets/index.js';
import { logger } from './utils/logger.js';
import { startAutoCleanJob } from './jobs/autoClean.job.js';
import { startOrphanMediaJob } from './jobs/orphanMedia.job.js';
import { startNotificationCleanupJob } from './jobs/notificationCleanup.job.js';
import { backfillGroupPostPrivacy } from './services/feedAccess.service.js';

let server;

async function bootstrap() {
  try {
    await connectDatabase();

    // Sync denormalized Post.groupPrivacy for legacy group posts so
    // feed filtering needs no public-group-id fetch. Idempotent and
    // normally a no-op; never block boot on it.
    try {
      const updated = await backfillGroupPostPrivacy();
      if (updated) logger.info(`Backfilled groupPrivacy on ${updated} group post(s)`);
    } catch (err) {
      logger.warn('groupPrivacy backfill skipped:', err.message);
    }

    const app = createApp();
    server = http.createServer(app);
    initSocketServer(server);
    startAutoCleanJob();
    startOrphanMediaJob();
    startNotificationCleanupJob();

    server.listen(env.PORT, () => {
      logger.info(
        `Pathshala CBS API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`
      );
    });
  } catch (err) {
    logger.error('Failed to start server:', err.message);
    process.exit(1);
  }
}

async function shutdown(signal) {
  logger.warn(`Received ${signal}. Shutting down gracefully...`);
  if (server) {
    server.close(async () => {
      await disconnectDatabase();
      process.exit(0);
    });
    setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10000).unref();
  } else {
    await disconnectDatabase();
    process.exit(0);
  }
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('unhandledRejection', (reason) => {
  logger.error('Unhandled Promise Rejection:', reason);
});

bootstrap();
