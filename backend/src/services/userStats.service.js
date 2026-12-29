import { User } from '../models/User.js';

/**
 * Denormalized user counters (stats.*) with a floor at zero.
 *
 * Increments are a plain $inc. Decrements are guarded in the filter
 * ('stats.x' >= amount) so a drifted/legacy counter can never go
 * negative (the schema min:0 validator does not run on $inc updates);
 * when the stored value is smaller than the decrement (drift), a
 * second guarded update clamps it to 0 instead of leaving it stale.
 * Only whitelisted stat fields may be adjusted.
 */
const STAT_FIELDS = new Set([
  'postsCount',
  'commentsCount',
  'followersCount',
  'followingCount',
  'reactionsReceived',
]);

export async function adjustUserStat(userId, field, delta) {
  if (!userId || !STAT_FIELDS.has(field) || !delta) return;
  const path = `stats.${field}`;
  if (delta > 0) {
    await User.updateOne({ _id: userId }, { $inc: { [path]: delta } });
    return;
  }
  const amount = -delta;
  const result = await User.updateOne(
    { _id: userId, [path]: { $gte: amount } },
    { $inc: { [path]: delta } }
  );
  if (!result?.modifiedCount && amount > 1) {
    // Counter had drifted below the amount being removed: clamp to 0
    // (still guarded so a concurrent increment is not clobbered below
    // what this decrement should leave — worst case it re-drifts up).
    await User.updateOne(
      { _id: userId, [path]: { $gt: 0, $lt: amount } },
      { $set: { [path]: 0 } }
    );
  }
}

/**
 * stats.reactionsReceived tracks reactions other members left on the
 * author's posts/comments. Self-reactions never count: pass actorId
 * for single-reaction toggles; bulk adjustments (post/comment delete
 * or restore) must already exclude self-reactions from the delta.
 */
export async function adjustReactionsReceived(authorId, delta, actorId = null) {
  if (!authorId || !delta) return;
  if (actorId && String(actorId) === String(authorId)) return;
  await adjustUserStat(authorId, 'reactionsReceived', delta);
}
