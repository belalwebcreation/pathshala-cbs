import { cloudinaryProvider } from '../integrations/storage/CloudinaryStorageProvider.js';
import { PostMedia } from '../models/PostMedia.js';
import { logger } from '../utils/logger.js';

export const ORPHAN_MEDIA_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const SWEEP_BATCH = 200;

/**
 * Delete post images that were uploaded (POST /posts/media) but never
 * attached to a post within 24h: removes the Cloudinary file and the
 * PostMedia row. Attached media (postId set) is never touched.
 * Exported for tests; `now`/`provider` are injectable.
 */
export async function runOrphanMediaSweep({ now = new Date(), provider = cloudinaryProvider } = {}) {
  const cutoff = new Date(now.getTime() - ORPHAN_MEDIA_MAX_AGE_MS);
  const orphans = await PostMedia.find({ postId: null, createdAt: { $lt: cutoff } })
    .select('_id provider providerFileId')
    .limit(SWEEP_BATCH)
    .lean();
  if (!orphans.length) return { scanned: 0, deleted: 0 };

  const cloudinaryOrphans = orphans.filter((m) => m.provider === 'cloudinary');
  await Promise.allSettled(
    cloudinaryOrphans.map((m) => provider.deleteFile({ publicId: m.providerFileId }))
  );
  // Re-check postId: null in the delete filter so media attached between
  // the scan and now is never removed.
  const result = await PostMedia.deleteMany({
    _id: { $in: orphans.map((m) => m._id) },
    postId: null,
  });
  return { scanned: orphans.length, deleted: result.deletedCount || 0 };
}

/** Hourly sweep, same wiring pattern as the auto-clean job. */
export function startOrphanMediaJob() {
  const run = () =>
    runOrphanMediaSweep()
      .then((r) => { if (r.deleted) logger.info(`Orphan media sweep deleted ${r.deleted} file(s)`); })
      .catch((err) => logger.warn('Orphan media sweep failed:', err.message));
  const timer = setInterval(run, 60 * 60 * 1000);
  timer.unref?.();
  setTimeout(run, 2 * 60 * 1000).unref?.();
  return timer;
}
