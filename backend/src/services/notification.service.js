import mongoose from 'mongoose';
import { MEMBER_STATUS } from '../constants/index.js';
import { Notification, NOTIFICATION_TYPES } from '../models/Notification.js';
import { NotificationPreference } from '../models/NotificationPreference.js';
import { User } from '../models/User.js';
import { UserBlock } from '../models/UserBlock.js';
import { Follow } from '../models/Follow.js';
import { emitToUser } from '../sockets/index.js';
import { privateGroupMemberIdsAmong } from './feedAccess.service.js';
import { ApiError } from '../utils/ApiError.js';
import { decodeCursor, encodeCursor, keysetCondition } from '../utils/cursor.js';
import { logger } from '../utils/logger.js';

/**
 * Central in-app notification creation. ALL creators (feed reactions,
 * comments/replies/mentions, follows, admin announcements) go through
 * here so preferences, block/banned checks, link validation, dedupe,
 * grouping and the socket emit can never drift between call sites.
 * Failures are logged, never thrown: the originating action already
 * succeeded and must not 500 because a notification failed.
 */

export const ACTOR_POPULATE_FIELDS = 'fullName username avatarUrl';
export const NOTIFICATION_RETENTION_MS = 180 * 24 * 60 * 60 * 1000;
export const READ_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
export const GROUP_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_GROUP_ACTORS = 100;
const MAX_LATEST_ACTORS = 5;

// type -> preference field. Mentions/replies fall back to inAppComments
// on legacy preference docs that predate their own toggles.
export const PREFERENCE_BY_TYPE = Object.freeze({
  reaction: 'inAppReactions',
  comment: 'inAppComments',
  reply: 'inAppReplies',
  mention: 'inAppMentions',
  follow: 'inAppFollows',
  follow_back: 'inAppFollows',
  message: 'inAppMessages',
  announcement: 'inAppAnnouncements',
  group_invite: 'inAppGroups',
  group_update: 'inAppGroups',
  membership_approved: 'inAppMembership',
  moderation: 'inAppModeration',
  community_group_join_request: 'inAppGroups',
  community_group_approved: 'inAppGroups',
  community_group_invite: 'inAppGroups',
  community_group_post: 'inAppGroups',
});
const PREF_FALLBACK = { inAppReplies: 'inAppComments', inAppMentions: 'inAppComments' };
export const DEFAULT_PREFERENCES = Object.freeze({
  inAppReactions: true,
  inAppComments: true,
  inAppMessages: true,
  inAppAnnouncements: true,
  inAppFollows: true,
  inAppMentions: true,
  inAppReplies: true,
  inAppGroups: true,
  inAppMembership: true,
  inAppModeration: true,
  emailDigest: false,
});

// Types whose unread rows aggregate by recipient+type+link.
const GROUPABLE_TYPES = new Set(['reaction', 'comment', 'reply', 'mention', 'follow']);
// Same actor+type+link inside the window is a duplicate, not a new event.
// Comment/reply/mention are absent: each is a distinct event (grouped,
// eventCount++) and callers pass an idempotencyKey per source row instead.
const DEFAULT_DEDUPE_WINDOWS = {
  reaction: 24 * 60 * 60 * 1000,
  follow: 7 * 24 * 60 * 60 * 1000,
  follow_back: 7 * 24 * 60 * 60 * 1000,
  announcement: 30 * 24 * 60 * 60 * 1000,
  membership_approved: 7 * 24 * 60 * 60 * 1000,
  group_invite: 24 * 60 * 60 * 1000,
  moderation: 60 * 60 * 1000,
};

/** Internal paths only: no scheme, no protocol-relative, no backslash or
 *  control-char smuggling. Anything else becomes '' (no link). */
export function sanitizeInternalLink(link) {
  const value = String(link || '').trim();
  if (!value) return '';
  if (value.length > 240) return '';
  if (!value.startsWith('/') || value.startsWith('//')) return '';
  if (/[\s\\\u0000-\u001f\u007f]/.test(value)) return '';
  if (/^\/[a-z][a-z0-9+.-]*:/i.test(value)) return '';
  return value;
}

export function preferenceEnabled(prefs, type, prefKey = null) {
  const key = prefKey || PREFERENCE_BY_TYPE[type];
  if (!key || !prefs) return true;
  if (typeof prefs[key] === 'boolean') return prefs[key];
  const fallback = PREF_FALLBACK[key];
  if (fallback && typeof prefs[fallback] === 'boolean') return prefs[fallback];
  return true;
}

export function buildGroupKey({ type, link, groupKey = null }) {
  if (groupKey) return String(groupKey).slice(0, 240);
  if (!GROUPABLE_TYPES.has(type) || !link) return '';
  return `${type}:${link}`.slice(0, 240);
}

/**
 * Dedupe/idempotency key. An explicit idempotencyKey is permanent (one
 * notification per source event). Windowed dedupe embeds a time bucket
 * so e.g. re-reacting next week can notify again.
 */
export function buildDedupeKey({
  recipientId, actorId, type, link, idempotencyKey = null,
  dedupeWindowMs = null, now = Date.now(),
}) {
  if (idempotencyKey) {
    return `${recipientId}:${String(idempotencyKey)}`.slice(0, 300);
  }
  const windowMs = dedupeWindowMs ?? DEFAULT_DEDUPE_WINDOWS[type] ?? null;
  if (!windowMs || !link) return null;
  const bucket = Math.floor(now / windowMs);
  return `${recipientId}:${actorId || 'system'}:${type}:${link}:${bucket}`.slice(0, 300);
}

// --- Creation rate cap (per actor, in-process; single-instance deploy) ---
export const NOTIFICATION_RATE = Object.freeze({
  windowMs: 60 * 1000,
  perActor: 300,
  perActorRecipient: 60,
});
const rateBuckets = new Map(); // key -> timestamps[]
export function checkNotificationRate(actorId, recipientId, now = Date.now()) {
  if (!actorId) return true; // system notifications are not actor-driven
  const cutoff = now - NOTIFICATION_RATE.windowMs;
  const check = (key, max) => {
    const hits = (rateBuckets.get(key) || []).filter((t) => t > cutoff);
    if (hits.length >= max) {
      rateBuckets.set(key, hits);
      return false;
    }
    hits.push(now);
    rateBuckets.set(key, hits);
    return true;
  };
  if (!check(`a:${actorId}`, NOTIFICATION_RATE.perActor)) return false;
  if (!check(`a:${actorId}:r:${recipientId}`, NOTIFICATION_RATE.perActorRecipient)) return false;
  if (rateBuckets.size > 10000) {
    for (const [key, hits] of rateBuckets) {
      if (!hits.length || hits[hits.length - 1] <= cutoff) rateBuckets.delete(key);
    }
  }
  return true;
}
export function resetNotificationRateForTests() {
  rateBuckets.clear();
}

async function populateNotification(notification) {
  if (!notification) return null;
  try {
    if (typeof notification.populate === 'function') {
      await notification.populate([
        { path: 'actorId', select: ACTOR_POPULATE_FIELDS },
        { path: 'latestActorIds', select: ACTOR_POPULATE_FIELDS },
      ]);
      return typeof notification.toObject === 'function'
        ? notification.toObject()
        : notification;
    }
    if (notification._id && mongoose.isValidObjectId(notification._id)) {
      const fresh = await Notification.findById(notification._id)
        .populate('actorId', ACTOR_POPULATE_FIELDS)
        .populate('latestActorIds', ACTOR_POPULATE_FIELDS)
        .lean();
      if (fresh) return fresh;
    }
  } catch { /* fall through to the unpopulated row */ }
  return typeof notification.toObject === 'function'
    ? notification.toObject()
    : notification;
}

async function unreadCountFor(recipientId) {
  try {
    return await Notification.countDocuments({ recipientId, isRead: false });
  } catch {
    return null;
  }
}

async function emitCreated(recipientId, notification, grouped) {
  const unreadCount = await unreadCountFor(recipientId);
  const payload = {
    notification,
    ...(unreadCount != null ? { unreadCount } : {}),
    ...(grouped ? { grouped: true } : {}),
  };
  // notification:new keeps existing clients' badge/list invalidation
  // working for grouped updates too; notification:updated lets newer
  // clients patch the row in place instead of treating it as brand new.
  emitToUser(recipientId, 'notification:new', payload);
  if (grouped) emitToUser(recipientId, 'notification:updated', payload);
}

export async function createNotification({
  recipientId,
  actorId = null,
  type,
  title,
  body = '',
  link = '',
  prefKey = null,
  dedupeWindowMs = null,
  idempotencyKey = null,
  groupKey = null,
  now = new Date(),
  // Only for idempotent system fan-outs (e.g. new group post to all
  // members, batched in the background): the per-actor rate cap would
  // otherwise silently drop recipients past 300/minute.
  skipRateLimit = false,
}) {
  try {
    if (!recipientId || !NOTIFICATION_TYPES.includes(type)) return null;
    if (actorId && String(recipientId) === String(actorId)) return null;
    const safeLink = sanitizeInternalLink(link);
    const nowDate = now instanceof Date ? now : new Date(now);
    const dedupeKey = buildDedupeKey({
      recipientId, actorId, type, link: safeLink,
      idempotencyKey, dedupeWindowMs, now: nowDate.getTime(),
    });

    // Fast dedupe path (also the race loser path below): an identical
    // notification already exists inside its window / for this event.
    if (dedupeKey) {
      const existing = await Notification.exists({ dedupeKey });
      if (existing) return null;
      const windowMs = dedupeWindowMs ?? DEFAULT_DEDUPE_WINDOWS[type] ?? null;
      if (windowMs && safeLink && !idempotencyKey) {
        const recent = await Notification.exists({
          recipientId, actorId, type, link: safeLink,
          lastEventAt: { $gte: new Date(nowDate.getTime() - windowMs) },
        });
        if (recent) return null;
      }
    } else if (dedupeWindowMs && safeLink) {
      const existing = await Notification.exists({
        recipientId, actorId, type, link: safeLink,
        createdAt: { $gte: new Date(nowDate.getTime() - dedupeWindowMs) },
      });
      if (existing) return null;
    }

    // Recipient must be a live, active member; actor (when present) must
    // not be banned/suspended/deleted. Pending recipients get nothing yet.
    const ids = [recipientId, ...(actorId ? [actorId] : [])];
    const users = await User.find({ _id: { $in: ids } })
      .select('_id status deletedAt')
      .lean();
    const byId = new Map(users.map((u) => [String(u._id), u]));
    const recipient = byId.get(String(recipientId));
    if (!recipient || recipient.deletedAt || recipient.status !== MEMBER_STATUS.ACTIVE) {
      return null;
    }
    if (actorId) {
      const actor = byId.get(String(actorId));
      if (
        !actor || actor.deletedAt ||
        actor.status === MEMBER_STATUS.BANNED ||
        actor.status === MEMBER_STATUS.SUSPENDED
      ) {
        return null;
      }
      const block = await UserBlock.exists({
        $or: [
          { blockerId: actorId, blockedId: recipientId },
          { blockerId: recipientId, blockedId: actorId },
        ],
      });
      if (block) return null;
    }

    const prefs = await NotificationPreference.findOne({ userId: recipientId }).lean();
    if (!preferenceEnabled(prefs, type, prefKey)) return null;

    if (!skipRateLimit && !checkNotificationRate(actorId, recipientId, nowDate.getTime())) return null;

    const resolvedGroupKey = buildGroupKey({ type, link: safeLink, groupKey });
    // Pipeline updates are not cast by Mongoose: actor comparisons inside
    // $in/$concatArrays must be ObjectIds to match stored actorIds.
    const actorObjectId =
      actorId && mongoose.isValidObjectId(actorId)
        ? new mongoose.Types.ObjectId(actorId)
        : actorId;
    const expiresAt = new Date(nowDate.getTime() + NOTIFICATION_RETENTION_MS);

    // Group into an existing unread row for the same groupKey. The
    // pipeline update is atomic: distinct-actor tracking, counts and
    // latest-actor slice move together under concurrency.
    if (resolvedGroupKey && actorId) {
      const grouped = await Notification.findOneAndUpdate(
        {
          recipientId,
          groupKey: resolvedGroupKey,
          isRead: false,
          lastEventAt: { $gte: new Date(nowDate.getTime() - GROUP_WINDOW_MS) },
          // A deduped repeat (same actor already in the group for a
          // dedupe-windowed type) must not bump counts.
          ...(dedupeKey ? { actorIds: { $ne: actorObjectId } } : {}),
        },
        [
          {
            $set: {
              actorId,
              title: String(title || '').slice(0, 160),
              body: String(body || '').slice(0, 300),
              link: safeLink,
              lastEventAt: nowDate,
              expiresAt,
              eventCount: { $add: [{ $ifNull: ['$eventCount', 1] }, 1] },
              actorIds: {
                $slice: [
                  {
                    $cond: [
                      { $in: [actorObjectId, { $ifNull: ['$actorIds', []] }] },
                      { $ifNull: ['$actorIds', []] },
                      { $concatArrays: [{ $ifNull: ['$actorIds', []] }, [actorObjectId]] },
                    ],
                  },
                  -MAX_GROUP_ACTORS,
                ],
              },
            },
          },
          {
            $set: {
              actorCount: { $size: '$actorIds' },
              latestActorIds: { $slice: ['$actorIds', -MAX_LATEST_ACTORS] },
            },
          },
        ],
        { new: true }
      );
      if (grouped) {
        const populated = await populateNotification(grouped);
        await emitCreated(recipientId, populated, true);
        return populated;
      }
      // No group row (or deduped repeat of a grouped type): if a dedupe
      // key was in play and a group row already contains this actor,
      // the repeat is a duplicate — suppress instead of a second row.
      if (dedupeKey) {
        const repeat = await Notification.exists({
          recipientId, groupKey: resolvedGroupKey, isRead: false, actorIds: actorObjectId,
          lastEventAt: { $gte: new Date(nowDate.getTime() - GROUP_WINDOW_MS) },
        });
        if (repeat) return null;
      }
    }

    let notification;
    try {
      notification = await Notification.create({
        recipientId,
        actorId,
        type,
        title: String(title || '').slice(0, 160),
        body: String(body || '').slice(0, 300),
        link: safeLink,
        groupKey: resolvedGroupKey,
        actorIds: actorId ? [actorObjectId] : [],
        latestActorIds: actorId ? [actorObjectId] : [],
        actorCount: actorId ? 1 : 0,
        eventCount: 1,
        dedupeKey,
        lastEventAt: nowDate,
        expiresAt,
      });
    } catch (err) {
      // Unique dedupeKey race: the winner already notified.
      if (err?.code === 11000 && dedupeKey) return null;
      throw err;
    }
    const populated = await populateNotification(notification);
    await emitCreated(recipientId, populated, false);
    return populated;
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
 * notified for this event (excludeIds), blocked/banned pairs and anyone
 * with mention (or legacy comment) notifications off — the last checks
 * live in createNotification; the block pre-filter here just saves work.
 */
export async function notifyMentions({
  mentions,
  actorId,
  actorName = '',
  link,
  excludeIds = [],
  snippet = '',
  idempotencyKey = null,
  groupId = null,
}) {
  try {
    const usernames = [...new Set((mentions || []).map((m) => String(m).toLowerCase()))];
    if (!usernames.length) return [];
    const users = await User.find({ username: { $in: usernames }, status: 'active', deletedAt: null })
      .select('_id username')
      .lean();
    const excluded = new Set([String(actorId), ...excludeIds.map(String)]);
    let targets = users.filter((u) => !excluded.has(String(u._id)));
    // Private community-group content: mentioned non-members (pending /
    // invited / banned included) must not be notified about it.
    const groupMembers = await privateGroupMemberIdsAmong(
      groupId,
      targets.map((t) => t._id)
    );
    if (groupMembers) {
      targets = targets.filter((t) => groupMembers.has(String(t._id)));
    }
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
            idempotencyKey: idempotencyKey ? `${idempotencyKey}:mention` : null,
          })
        )
    );
    return created.filter(Boolean);
  } catch (err) {
    logger.warn('Mention notifications failed:', err.message);
    return [];
  }
}

/**
 * Fan an admin announcement out to every active member (except the
 * author), honouring inAppAnnouncements and block relationships with
 * the author. Batched by _id cursor; dedupeKey makes re-publish /
 * retry idempotent per announcement+recipient. Never throws.
 */
export async function notifyAnnouncement({ announcement, actorId }) {
  const result = { recipients: 0, created: 0, skipped: 0 };
  try {
    if (!announcement?._id || !actorId) return result;
    const actor = await User.findById(actorId).select('_id status deletedAt').lean();
    if (
      !actor || actor.deletedAt ||
      actor.status === MEMBER_STATUS.BANNED ||
      actor.status === MEMBER_STATUS.SUSPENDED
    ) {
      return result;
    }
    const title = String(
      announcement.titleBn || announcement.titleEn || 'ঘোষণা / Announcement'
    ).slice(0, 160);
    const body = String(announcement.bodyBn || announcement.bodyEn || '').slice(0, 300);
    const link = '/feed';
    const groupKey = `announcement:${announcement._id}`;
    const now = new Date();
    const expiresAt = new Date(now.getTime() + NOTIFICATION_RETENTION_MS);
    const actorDoc = await User.findById(actorId)
      .select(ACTOR_POPULATE_FIELDS)
      .lean()
      .catch(() => null);

    let lastId = null;
    for (;;) {
      const filter = {
        status: MEMBER_STATUS.ACTIVE,
        deletedAt: null,
        _id: { $ne: actorId, ...(lastId ? { $gt: lastId } : {}) },
      };
      const batch = await User.find(filter).select('_id').sort({ _id: 1 }).limit(500).lean();
      if (!batch.length) break;
      lastId = batch[batch.length - 1]._id;
      result.recipients += batch.length;
      const ids = batch.map((u) => u._id);

      const [prefRows, blockRows] = await Promise.all([
        NotificationPreference.find({ userId: { $in: ids } })
          .select('userId inAppAnnouncements')
          .lean(),
        UserBlock.find({
          $or: [
            { blockerId: actorId, blockedId: { $in: ids } },
            { blockedId: actorId, blockerId: { $in: ids } },
          ],
        }).select('blockerId blockedId').lean(),
      ]);
      const optedOut = new Set(
        prefRows.filter((p) => p.inAppAnnouncements === false).map((p) => String(p.userId))
      );
      const blocked = new Set(
        blockRows.map((b) =>
          String(b.blockerId) === String(actorId) ? String(b.blockedId) : String(b.blockerId)
        )
      );
      const docs = ids
        .filter((id) => !optedOut.has(String(id)) && !blocked.has(String(id)))
        .map((recipientId) => ({
          recipientId,
          actorId,
          type: 'announcement',
          title,
          body,
          link,
          groupKey,
          actorIds: [actorId],
          latestActorIds: [actorId],
          actorCount: 1,
          eventCount: 1,
          dedupeKey: `${recipientId}:announcement:${announcement._id}`.slice(0, 300),
          lastEventAt: now,
          expiresAt,
        }));
      result.skipped += batch.length - docs.length;
      if (!docs.length) continue;
      let inserted = [];
      try {
        inserted = await Notification.insertMany(docs, { ordered: false });
      } catch (err) {
        // Duplicate dedupeKeys (re-publish) are expected; keep the rest.
        inserted = err?.insertedDocs || [];
        if (!inserted.length && err?.code !== 11000) throw err;
      }
      result.created += inserted.length;
      result.skipped += docs.length - inserted.length;
      for (const doc of inserted) {
        const plain = typeof doc.toObject === 'function' ? doc.toObject() : doc;
        emitToUser(plain.recipientId, 'notification:new', {
          notification: {
            ...plain,
            actorId: actorDoc || plain.actorId,
            latestActorIds: actorDoc ? [actorDoc] : plain.latestActorIds,
          },
        });
      }
    }
    return result;
  } catch (err) {
    logger.warn('Announcement notifications failed:', err.message);
    return result;
  }
}

export async function deleteFollowNotificationsBetween(a,b,{types=['follow']}={}){
  try{
    const rows=await Notification.find({type:{$in:types},$or:[{recipientId:a,actorId:b},{recipientId:b,actorId:a}]}).select('_id recipientId isRead').lean();
    if(!rows.length)return 0;
    await Notification.deleteMany({_id:{$in:rows.map(r=>r._id)}});
    for(const r of rows) emitToUser(r.recipientId,'notification:deleted',{notificationId:String(r._id),id:String(r._id)});
    return rows.length;
  }catch{return 0}
}
async function enrichFollowState(userId,items){
  const actorIds=[...new Set(items.filter(n=>['follow','follow_back'].includes(n.type)).map(n=>String(n.actorId?._id||n.actorId)).filter(Boolean))];
  if(!actorIds.length)return items;
  const rows=await Follow.find({$or:[{followerId:userId,followingId:{$in:actorIds}},{followerId:{$in:actorIds},followingId:userId}]}).select('followerId followingId').lean();
  const map=new Map(actorIds.map(id=>[id,{isFollowing:false,followsMe:false,isMutual:false}]));
  for(const r of rows){const f=map.get(String(r.followerId)===String(userId)?String(r.followingId):String(r.followerId));if(f){if(String(r.followerId)===String(userId))f.isFollowing=true;else f.followsMe=true;}}
  for(const f of map.values())f.isMutual=f.isFollowing&&f.followsMe;
  return items.map(n=>['follow','follow_back'].includes(n.type)?{...n,followState:map.get(String(n.actorId?._id||n.actorId))||{isFollowing:false,followsMe:false,isMutual:false}}:n);
}
// --- Read-side operations (routes delegate here; socket sync included) ---

export async function listNotifications(userId, { cursor = null, page = null, limit = 20, unreadOnly = false, type = null } = {}) {
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
  const conditions = [{ recipientId: userId }];
  if (unreadOnly) conditions.push({ isRead: false });
  if (type) {
    if (!NOTIFICATION_TYPES.includes(type)) {
      throw ApiError.badRequest('Invalid notification type', null, 'INVALID_NOTIFICATION_TYPE');
    }
    conditions.push({ type });
  }
  let skip = 0;
  if (cursor) {
    const [lastEventAt, id] = decodeCursor(cursor, 2);
    const date = new Date(lastEventAt);
    if (Number.isNaN(date.getTime()) || !mongoose.isValidObjectId(id)) {
      throw ApiError.badRequest('Invalid pagination cursor', null, 'INVALID_CURSOR');
    }
    conditions.push(keysetCondition(['lastEventAt', '_id'], [date, new mongoose.Types.ObjectId(id)]));
  } else if (page != null) {
    // Legacy page/limit clients keep working; cursor is preferred.
    skip = (Math.max(1, Number(page) || 1) - 1) * safeLimit;
  }
  const filter = conditions.length === 1 ? conditions[0] : { $and: conditions };
  const [fetched, total, unreadCount] = await Promise.all([
    Notification.find(filter)
      .populate('actorId', ACTOR_POPULATE_FIELDS)
      .populate('latestActorIds', ACTOR_POPULATE_FIELDS)
      .sort({ lastEventAt: -1, _id: -1 })
      .skip(skip)
      .limit(safeLimit + 1)
      .lean(),
    Notification.countDocuments(filter),
    Notification.countDocuments({ recipientId: userId, isRead: false }),
  ]);
  // Collapse legacy duplicate follow/follow_back rows (same actor+type)
  // and delete the extras so counts heal themselves.
  const seenFollow = new Set(); const dupeIds = [];
  const deduped = fetched.filter((n) => {
    if (!['follow','follow_back'].includes(n.type)) return true;
    const k = `${n.type}:${String(n.actorId?._id||n.actorId)}`;
    if (seenFollow.has(k)) { dupeIds.push(n._id); return false; }
    seenFollow.add(k); return true;
  });
  if (dupeIds.length) Notification.deleteMany({ _id: { $in: dupeIds }, recipientId: userId }).catch(() => {});
  const items = await enrichFollowState(userId, deduped.slice(0, safeLimit));
  const hasMore = fetched.length > safeLimit;
  const last = items[items.length - 1];
  return {
    items,
    page: page != null && !cursor ? Math.max(1, Number(page) || 1) : undefined,
    limit: safeLimit,
    total,
    unreadCount,
    hasMore,
    nextCursor:
      hasMore && last
        ? encodeCursor([new Date(last.lastEventAt || last.createdAt).toISOString(), String(last._id)])
        : null,
  };
}

export async function getUnreadCount(userId) {
  const [unreadCount, total] = await Promise.all([
    Notification.countDocuments({ recipientId: userId, isRead: false }),
    Notification.countDocuments({ recipientId: userId }),
  ]);
  return { unreadCount, total };
}

function assertNotificationId(id) {
  if (!mongoose.isValidObjectId(id)) throw ApiError.notFound('Notification not found');
}

async function setReadState(userId, id, isRead) {
  assertNotificationId(id);
  const now = new Date();
  const updated = await Notification.findOneAndUpdate(
    { _id: id, recipientId: userId },
    {
      $set: isRead
        ? { isRead: true, readAt: now, expiresAt: new Date(now.getTime() + READ_RETENTION_MS) }
        : {
            isRead: false,
            readAt: null,
            expiresAt: new Date(now.getTime() + NOTIFICATION_RETENTION_MS),
          },
    },
    { new: true }
  )
    .populate('actorId', ACTOR_POPULATE_FIELDS)
    .populate('latestActorIds', ACTOR_POPULATE_FIELDS)
    .lean();
  if (!updated) throw ApiError.notFound('Notification not found');
  const unreadCount = await unreadCountFor(userId);
  emitToUser(userId, isRead ? 'notification:read' : 'notification:unread', {
    notificationId: String(updated._id),
    id: String(updated._id),
    notification: updated,
    ...(unreadCount != null ? { unreadCount } : {}),
  });
  return { notification: updated, unreadCount };
}

export const markNotificationRead = (userId, id) => setReadState(userId, id, true);
export const markNotificationUnread = (userId, id) => setReadState(userId, id, false);

export async function markAllNotificationsRead(userId) {
  const now = new Date();
  const result = await Notification.updateMany(
    { recipientId: userId, isRead: false },
    {
      $set: {
        isRead: true,
        readAt: now,
        expiresAt: new Date(now.getTime() + READ_RETENTION_MS),
      },
    }
  );
  const payload = {
    markedAllRead: true,
    modifiedCount: result.modifiedCount || 0,
    unreadCount: 0,
  };
  emitToUser(userId, 'notification:read-all', payload);
  emitToUser(userId, 'notification:all-read', payload);
  return payload;
}

export async function deleteNotification(userId, id) {
  assertNotificationId(id);
  const deleted = await Notification.findOneAndDelete({ _id: id, recipientId: userId }).lean();
  if (!deleted) throw ApiError.notFound('Notification not found');
  const unreadCount = await unreadCountFor(userId);
  emitToUser(userId, 'notification:deleted', {
    notificationId: String(deleted._id),
    id: String(deleted._id),
    ...(unreadCount != null ? { unreadCount } : {}),
  });
  return { deleted: true, id: String(deleted._id), unreadCount };
}

export async function clearReadNotifications(userId) {
  const result = await Notification.deleteMany({ recipientId: userId, isRead: true });
  const unreadCount = await unreadCountFor(userId);
  const payload = {
    cleared: true,
    scope: 'read',
    deletedCount: result.deletedCount || 0,
    ...(unreadCount != null ? { unreadCount } : {}),
  };
  emitToUser(userId, 'notification:cleared', payload);
  return payload;
}

export async function getNotificationPreferences(userId) {
  const prefs = await NotificationPreference.findOne({ userId }).lean();
  return { ...DEFAULT_PREFERENCES, ...(prefs || {}) };
}

export async function updateNotificationPreferences(userId, patch) {
  const allowed = {};
  for (const key of Object.keys(DEFAULT_PREFERENCES)) {
    if (typeof patch?.[key] === 'boolean') allowed[key] = patch[key];
  }
  const prefs = await NotificationPreference.findOneAndUpdate(
    { userId },
    { $set: allowed },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
  return { ...DEFAULT_PREFERENCES, ...prefs };
}

/**
 * Retention sweep for rows the TTL index cannot see (legacy docs with no
 * expiresAt) plus a lastEventAt backfill so cursor sorting is total.
 * TTL handles everything with expiresAt set. Batched; never throws.
 */
export async function cleanupExpiredNotifications({ now = new Date(), batchSize = 1000 } = {}) {
  const result = { backfilled: 0, deletedRead: 0, deletedOld: 0 };
  try {
    const backfill = await Notification.updateMany(
      { lastEventAt: { $exists: false } },
      [{ $set: { lastEventAt: '$createdAt' } }]
    );
    result.backfilled = backfill.modifiedCount || 0;

    const readCutoff = new Date(now.getTime() - READ_RETENTION_MS);
    const oldCutoff = new Date(now.getTime() - NOTIFICATION_RETENTION_MS);
    // deleteMany has no limit; loop over id batches to bound each delete.
    const sweep = async (filter) => {
      let deleted = 0;
      for (;;) {
        const rows = await Notification.find(filter).select('_id').limit(batchSize).lean();
        if (!rows.length) break;
        const res = await Notification.deleteMany({ _id: { $in: rows.map((r) => r._id) } });
        deleted += res.deletedCount || 0;
        if (rows.length < batchSize) break;
      }
      return deleted;
    };
    result.deletedRead = await sweep({
      isRead: true,
      readAt: { $lt: readCutoff },
      expiresAt: null,
    });
    result.deletedOld = await sweep({
      createdAt: { $lt: oldCutoff },
      expiresAt: null,
    });
    return result;
  } catch (err) {
    logger.warn('Notification cleanup failed:', err.message);
    return result;
  }
}
