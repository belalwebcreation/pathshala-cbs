import mongoose from 'mongoose';
import { MEMBER_STATUS, RESERVED_USERNAMES } from '../constants/index.js';
import { cloudinaryProvider } from '../integrations/storage/CloudinaryStorageProvider.js';
import { BookReview } from '../models/BookReview.js';
import { Follow } from '../models/Follow.js';
import { ReadingList, SHELF_KEYS } from '../models/ReadingList.js';
import { ConversationParticipant } from '../models/ConversationParticipant.js';
import { ReadingListItem } from '../models/ReadingListItem.js';
import { User } from '../models/User.js';
import { UserBlock } from '../models/UserBlock.js';
import { isUserOnline, refreshPresenceForUser } from '../sockets/index.js';
import { ApiError } from '../utils/ApiError.js';
import { decodeCursor, encodeCursor, keysetCondition } from '../utils/cursor.js';
import { logger } from '../utils/logger.js';
import {
  getBannedAuthorIds,
  getBlockedIds,
  isModerator,
  normalizeViewer,
} from './feedAccess.service.js';
import {
  FOLLOW_BACK_SYSTEM_MESSAGE,
  messagingService,
} from './messaging.service.js';
import {
  createNotification,
  deleteFollowNotificationsBetween,
} from './notification.service.js';
import { adjustUserStat } from './userStats.service.js';

export const USERNAME_COOLDOWN_MS = 30 * 24 * 60 * 60 * 1000;
export const USERNAME_PATTERN = /^[a-z0-9._-]{3,30}$/;
export { RESERVED_USERNAMES };

const PUBLIC_PROFILE_FIELDS =
  'fullName username avatarUrl coverUrl bio location interests favoriteGenres role status stats privacy createdAt lastSeenAt';
const OWN_PROFILE_FIELDS =
  'fullName username avatarUrl coverUrl bio location interests favoriteGenres role status onboardingCompleted privacy stats createdAt usernameChangedAt';
export const PROFILE_MEDIA_KINDS = ['avatar', 'cover'];

function escapeRegex(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Privacy flags that are safe to show other members: they drive public
 * UI (location line, reading-list tab, message button). Presence/read
 * receipt preferences are the owner's business only and are included
 * solely on the owner's own payload (full=true).
 */
export function safePrivacyFlags(user, { full = false } = {}) {
  const privacy = user?.privacy || {};
  const flags = {
    showLocation: privacy.showLocation !== false,
    showReadingLists: privacy.showReadingLists !== false,
    allowMessages: privacy.allowMessages !== false,
  };
  if (full) {
    flags.showOnlineStatus = privacy.showOnlineStatus !== false;
    flags.showLastSeen = privacy.showLastSeen !== false;
    flags.readReceipts = privacy.readReceipts !== false;
  }
  return flags;
}

/** Resolve an id-or-username (profile URLs accept both) or 404. */
async function resolveTarget(idOrUsername, select = 'username status') {
  const raw = String(idOrUsername || '').trim();
  let user = null;
  if (mongoose.isValidObjectId(raw)) {
    user = await User.findOne({ _id: raw, deletedAt: null }).select(select).lean();
  }
  if (!user && raw) {
    user = await User.findOne({ username: raw.toLowerCase(), deletedAt: null })
      .select(select)
      .lean();
  }
  if (!user) throw ApiError.notFound('Member not found', 'MEMBER_NOT_FOUND');
  return user;
}

/** Block relationship between viewer and target, both directions. */
async function blockState(viewerId, targetId) {
  if (!viewerId || String(viewerId) === String(targetId)) {
    return { isBlocked: false, blockedMe: false };
  }
  const [mine, theirs] = await Promise.all([
    UserBlock.exists({ blockerId: viewerId, blockedId: targetId }),
    UserBlock.exists({ blockerId: targetId, blockedId: viewerId }),
  ]);
  return { isBlocked: Boolean(mine), blockedMe: Boolean(theirs) };
}

const HIDDEN_STATUSES = [
  MEMBER_STATUS.BANNED,
  MEMBER_STATUS.SUSPENDED,
  MEMBER_STATUS.PENDING,
];

/**
 * Visibility gate for profile sub-resources (reading lists, reviews,
 * followers/following), mirroring commentService.listByAuthor: a
 * banned/suspended/pending member, or one in a block relationship
 * with the viewer (either direction), is a 404 for regular viewers.
 * The member themself and moderators always pass.
 */
async function assertSubResourceVisible(target, viewer) {
  const v = normalizeViewer(viewer);
  if (v && v.id === String(target._id)) return;
  if (isModerator(v)) return;
  if (HIDDEN_STATUSES.includes(target.status)) {
    throw ApiError.notFound('Member not found', 'MEMBER_NOT_FOUND');
  }
  const { isBlocked, blockedMe } = await blockState(v?.id, target._id);
  if (isBlocked || blockedMe) {
    throw ApiError.notFound('Member not found', 'MEMBER_NOT_FOUND');
  }
}

/** Validate a [createdAt, _id] keyset cursor; returns a Mongo condition. */
function cursorCondition(cursor) {
  if (!cursor) return {};
  const [createdAt, id] = decodeCursor(cursor, 2);
  const date = new Date(createdAt);
  if (Number.isNaN(date.getTime()) || !mongoose.isValidObjectId(id)) {
    throw ApiError.badRequest('Invalid pagination cursor', null, 'INVALID_CURSOR');
  }
  return keysetCondition(['createdAt', '_id'], [date, new mongoose.Types.ObjectId(id)]);
}

function pageShape({ rows, limit, page, cursor, total }) {
  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit);
  return {
    items,
    total,
    page: cursor ? undefined : page,
    limit,
    hasMore,
    nextCursor:
      hasMore && items.length
        ? encodeCursor([
            new Date(items[items.length - 1].createdAt).toISOString(),
            String(items[items.length - 1]._id),
          ])
        : null,
  };
}

function nextUsernameChangeAt(user) {
  if (!user?.usernameChangedAt) return null;
  const next = new Date(user.usernameChangedAt).getTime() + USERNAME_COOLDOWN_MS;
  return next > Date.now() ? new Date(next) : null;
}

/**
 * Cloudinary publicId of a profile image URL, but only when it points
 * into the owner's own profile folder — arbitrary external URLs (e.g.
 * a Google avatar) yield '' and are never sent to Cloudinary delete.
 */
export function ownProfilePublicIdFromUrl(url, userId) {
  try {
    const parsed = new URL(String(url || ''));
    if (parsed.hostname !== 'res.cloudinary.com') return '';
    const marker = `/pathshala-cbs/profiles/${userId}/`;
    const idx = parsed.pathname.indexOf(marker);
    if (idx === -1) return '';
    return decodeURIComponent(parsed.pathname.slice(idx + 1)).replace(
      /\.[a-z0-9]+$/i,
      ''
    );
  } catch {
    return '';
  }
}

async function deleteCloudinaryQuietly(publicIds) {
  const ids = [...new Set((publicIds || []).filter(Boolean))];
  if (!ids.length) return;
  const results = await Promise.allSettled(
    ids.map((publicId) => cloudinaryProvider.deleteFile({ publicId }))
  );
  for (const result of results) {
    if (result.status === 'rejected') {
      logger.error('Profile media Cloudinary cleanup failed', result.reason);
    }
  }
}

/**
 * Viewer-relative follow flags for a set of member ids, in one query:
 * isFollowing (viewer -> member), followsMe (member -> viewer), isMutual,
 * plus the same trio nested as followState. Anonymous viewers get
 * all-false flags.
 */
async function followFlagsFor(viewerId, memberIds) {
  const flags = new Map(
    memberIds.map((id) => [
      String(id),
      { isFollowing: false, followsMe: false, isMutual: false },
    ])
  );
  const finish = () => {
    for (const f of flags.values()) {
      f.isMutual = f.isFollowing && f.followsMe;
      f.followState = {
        isFollowing: f.isFollowing,
        followsMe: f.followsMe,
        isMutual: f.isMutual,
      };
    }
    return flags;
  };
  if (!viewerId || !memberIds.length) return finish();
  const ids = memberIds.map(String).filter((id) => id !== String(viewerId));
  if (!ids.length) return finish();
  const rows = await Follow.find({
    $or: [
      { followerId: viewerId, followingId: { $in: ids } },
      { followerId: { $in: ids }, followingId: viewerId },
    ],
  })
    .select('followerId followingId')
    .lean();
  for (const row of rows) {
    if (String(row.followerId) === String(viewerId)) {
      const f = flags.get(String(row.followingId));
      if (f) f.isFollowing = true;
    } else {
      const f = flags.get(String(row.followerId));
      if (f) f.followsMe = true;
    }
  }
  return finish();
}

function revokeStorageLinksBetween(a, b) {
  import('./storage.service.js')
    .then((m) => m.storageService?.revokeLinkAccessBetweenUsers?.(a, b))
    .catch(() => {});
}

/**
 * A follow just became mutual: open the direct conversation (gate bypassed
 * internally — eligibility is exactly this event), drop the welcome system
 * message, and notify BOTH members with a Chat link. Failures are logged,
 * never thrown: the follow itself already succeeded, and surfacing a 500
 * would make the client retry into an unfollow.
 */
async function celebrateMutualFollow(actorId, targetId) {
  try {
    await deleteFollowNotificationsBetween(actorId, targetId, { types: ['follow'] });
    const conversation = await messagingService.ensureDirectConversation(actorId, targetId);
    const conversationId = String(conversation._id);
    await messagingService.postSystemMessage(
      conversationId,
      actorId,
      FOLLOW_BACK_SYSTEM_MESSAGE
    );
    const link = `/messages?conversation=${conversationId}`;
    const title = '🎉 নতুন বন্ধু যুক্ত হয়েছেন! / You have a new friend!';
    const body =
      'এখন আপনারা Messenger-এ চ্যাট করতে পারবেন। / You can now chat on Messenger.';
    await Promise.all([
      createNotification({
        recipientId: actorId,
        actorId: targetId,
        type: 'follow_back',
        title,
        body,
        link,
      }),
      createNotification({
        recipientId: targetId,
        actorId,
        type: 'follow_back',
        title,
        body,
        link,
      }),
    ]);
    return conversationId;
  } catch (err) {
    logger.error('Mutual-follow celebration failed', err);
    return null;
  }
}

/**
 * Presence for the profile hero, mirroring the socket audience rule:
 * only the member themself, a mutual-follow partner, or someone
 * sharing a conversation may see online/last-seen, and only when the
 * member's privacy allows it (showOnlineStatus off hides both, as on
 * the socket path). Returns {} when presence must stay hidden, so
 * the client simply renders no badge. Moderators get no special
 * presence access.
 */
async function profilePresence(user, viewer, flags) {
  const isOwn = Boolean(viewer && viewer.id === String(user._id));
  if (!viewer) return {};
  if (!isOwn) {
    if (user.privacy?.showOnlineStatus === false) return {};
    let allowed = Boolean(flags?.isMutual);
    if (!allowed) {
      const mine = await ConversationParticipant.find({
        userId: viewer.id,
        leftAt: null,
      })
        .select('conversationId')
        .lean()
        .catch(() => []);
      if (mine.length) {
        const shared = await ConversationParticipant.exists({
          conversationId: { $in: mine.map((m) => m.conversationId) },
          userId: user._id,
          leftAt: null,
        }).catch(() => null);
        allowed = Boolean(shared);
      }
    }
    if (!allowed) return {};
  }
  const online = isUserOnline(user._id);
  const presence = { online };
  if (!online && (isOwn || user.privacy?.showLastSeen !== false) && user.lastSeenAt) {
    presence.lastSeen =
      user.lastSeenAt instanceof Date
        ? user.lastSeenAt.toISOString()
        : user.lastSeenAt;
  }
  return presence;
}

export const userService = {
  /**
   * Reading-partner suggestions, sorted by matchScore.
   * Score: shared genre x3, shared interest x2, shared book (same
   * ReadingList title or BookReview title) x5.
   * Tabs: recommended (all), followsYou (they follow you, you do not
   * follow back yet), matched (mutual follow). Optional genre /
   * interest / location filters (location only matches members who
   * show it). Response keeps the legacy { items, myInterests,
   * myGenres } shape and adds data (same array) + pagination meta.
   * Candidate pool is capped (see limit below) before in-memory
   * scoring, so meta.total is the filtered pool size.
   */
  async listReadingPartners(viewerId, options = {}) {
    const {
      limit = 24,
      page = 1,
      tab = 'recommended',
      filter,
      genre = '',
      interest = '',
      location = '',
    } = options || {};
    const safeLimit = Math.min(50, Math.max(1, Math.floor(Number(limit)) || 24));
    const safePage = Math.min(1000, Math.max(1, Math.floor(Number(page)) || 1));
    const tabAliases = {
      recommended: 'recommended',
      followsyou: 'followsYou',
      'follows-you': 'followsYou',
      follows_you: 'followsYou',
      matched: 'matched',
      mutual: 'matched',
    };
    const safeTab = tabAliases[String(filter || tab || 'recommended').trim().toLowerCase()];
    if (!safeTab) {
      throw ApiError.badRequest('Invalid reading-partners tab', null, 'INVALID_TAB');
    }
    const me = await User.findById(viewerId)
      .select('interests favoriteGenres location deletedAt')
      .lean();
    if (!me || me.deletedAt) {
      throw ApiError.notFound('User not found', 'USER_NOT_FOUND');
    }
    const myInterests = me.interests || [];
    const myGenres = me.favoriteGenres || [];
    const blocked = await getBlockedIds(viewerId);
    const candidates = await User.find({
      _id: { $nin: [viewerId, ...blocked] },
      status: MEMBER_STATUS.ACTIVE,
      deletedAt: null,
    })
      .select(PUBLIC_PROFILE_FIELDS)
      .sort({ lastSeenAt: -1, 'stats.followersCount': -1, createdAt: -1 })
      .limit(500)
      .lean();
    const lower = (a) => new Set((a || []).map((x) => String(x).toLowerCase()));
    const iSet = lower(myInterests);
    const gSet = lower(myGenres);
    const genreFilter = String(genre || '').trim().toLowerCase();
    const interestFilter = String(interest || '').trim().toLowerCase();
    const locationFilter = String(location || '').trim().toLowerCase();

    // Shared reading history: my shelf + review titles vs candidates'.
    const bookKey = (title, author) =>
      `${String(title || '').trim().toLowerCase().replace(/\s+/g, ' ')}|${String(author || '')
        .trim()
        .toLowerCase()
        .replace(/\s+/g, ' ')}`;
    const candidateIds = candidates.map((u) => u._id);
    const [myItems, myReviews, theirItems, theirReviews] = candidateIds.length
      ? await Promise.all([
          ReadingListItem.find({ ownerId: viewerId })
            .select('title author')
            .limit(1000)
            .lean()
            .catch(() => []),
          BookReview.find({ authorId: viewerId, deletedAt: null })
            .select('bookTitle bookAuthor')
            .limit(1000)
            .lean()
            .catch(() => []),
          ReadingListItem.find({ ownerId: { $in: candidateIds } })
            .select('ownerId title author')
            .limit(5000)
            .lean()
            .catch(() => []),
          BookReview.find({ authorId: { $in: candidateIds }, deletedAt: null })
            .select('authorId bookTitle bookAuthor')
            .limit(5000)
            .lean()
            .catch(() => []),
        ])
      : [[], [], [], []];
    const myBookKeys = new Set([
      ...myItems.map((i) => bookKey(i.title, i.author)),
      ...myReviews.map((r) => bookKey(r.bookTitle, r.bookAuthor)),
    ]);
    const showListsById = new Map(
      candidates.map((u) => [String(u._id), u.privacy?.showReadingLists !== false])
    );
    const sharedBooksById = new Map();
    const addShared = (ownerId, title, author) => {
      if (!myBookKeys.has(bookKey(title, author))) return;
      const key = String(ownerId);
      if (!sharedBooksById.has(key)) sharedBooksById.set(key, new Map());
      sharedBooksById.get(key).set(bookKey(title, author), String(title).trim());
    };
    for (const item of theirItems) {
      // Private shelves never contribute (or leak) shared titles.
      if (showListsById.get(String(item.ownerId))) {
        addShared(item.ownerId, item.title, item.author);
      }
    }
    for (const review of theirReviews) {
      addShared(review.authorId, review.bookTitle, review.bookAuthor);
    }

    const flags = await followFlagsFor(viewerId, candidateIds);
    const scored = candidates
      .map((u) => {
        const sharedInterests = (u.interests || []).filter((x) =>
          iSet.has(String(x).toLowerCase())
        );
        const sharedGenres = (u.favoriteGenres || []).filter((x) =>
          gSet.has(String(x).toLowerCase())
        );
        const sharedBooks = [...(sharedBooksById.get(String(u._id))?.values() || [])];
        const privacy = safePrivacyFlags(u);
        const item = {
          ...u,
          privacy,
          sharedInterests,
          sharedGenres,
          sharedBooks,
          sharedBookCount: sharedBooks.length,
          matchScore:
            sharedInterests.length * 2 + sharedGenres.length * 3 + sharedBooks.length * 5,
          ...(flags.get(String(u._id)) || {}),
        };
        // Privacy settings must hold here too: never leak a hidden
        // location, and raw lastSeenAt never leaves the server.
        if (!privacy.showLocation) delete item.location;
        delete item.lastSeenAt;
        return item;
      })
      .filter((u) => {
        if (safeTab === 'followsYou' && !(u.followsMe && !u.isFollowing)) return false;
        if (safeTab === 'matched' && !u.isMutual) return false;
        if (
          genreFilter &&
          !(u.favoriteGenres || []).some((g) => String(g).toLowerCase() === genreFilter)
        ) {
          return false;
        }
        if (
          interestFilter &&
          !(u.interests || []).some((i) => String(i).toLowerCase() === interestFilter)
        ) {
          return false;
        }
        if (
          locationFilter &&
          (!u.privacy.showLocation ||
            !String(u.location || '').toLowerCase().includes(locationFilter))
        ) {
          return false;
        }
        return true;
      })
      .sort(
        (a, b) =>
          b.matchScore - a.matchScore ||
          b.sharedBookCount - a.sharedBookCount ||
          (b.stats?.followersCount || 0) - (a.stats?.followersCount || 0) ||
          String(a.username || '').localeCompare(String(b.username || ''))
      );
    const total = scored.length;
    const items = scored.slice((safePage - 1) * safeLimit, safePage * safeLimit);
    const meta = {
      page: safePage,
      limit: safeLimit,
      total,
      hasMore: safePage * safeLimit < total,
      tab: safeTab,
    };
    return { items, data: items, myInterests, myGenres, myLocation: me.location || '', ...meta, meta };
  },

  async listMembers({ q = '', interest = '', genre = '', sort = 'recent', page = 1, limit = 12, viewerId = null, viewer = null }) {
    const v = normalizeViewer(viewer) || (viewerId ? { id: String(viewerId) } : null);
    const filter = { deletedAt: null, status: 'active' };
    if (q.trim()) {
      const rx = new RegExp(escapeRegex(q.trim()), 'i');
      filter.$or = [{ fullName: rx }, { username: rx }];
    }
    if (interest) filter.interests = interest;
    if (genre) filter.favoriteGenres = genre;

    const sortSpec =
      sort === 'popular'
        ? { 'stats.followersCount': -1, createdAt: -1 }
        : { createdAt: -1 };

    const skip = (page - 1) * limit;
    const [items, total, blockedRows] = await Promise.all([
      User.find(filter)
        .select('fullName username avatarUrl bio interests favoriteGenres role stats createdAt privacy.showLocation privacy.showReadingLists privacy.allowMessages location')
        .sort(sortSpec)
        .skip(skip)
        .limit(limit)
        .lean(),
      User.countDocuments(filter),
      v
        ? UserBlock.find({ blockerId: v.id }).select('blockedId').lean()
        : Promise.resolve([]),
    ]);

    const blockedIds = new Set(blockedRows.map((r) => String(r.blockedId)));
    const flags = await followFlagsFor(v?.id, items.map((u) => u._id));
    const safeItems = items.map((u) => {
      const privacy = safePrivacyFlags(u);
      if (!privacy.showLocation) delete u.location;
      return {
        ...u,
        privacy,
        isBlocked: blockedIds.has(String(u._id)),
        ...flags.get(String(u._id)),
      };
    });

    return { items: safeItems, page, limit, total, hasMore: skip + items.length < total };
  },

  /**
   * Public profile. Banned/suspended/pending members are a 404 for
   * everyone but themself/moderators, as is a member who blocked the
   * viewer. A member the viewer blocked still renders (with
   * isBlocked=true) so the client can offer Unblock. Only safe privacy
   * flags leave the server; location honours showLocation.
   */
  async getPublicProfile(idOrUsername, viewer = null) {
    const v = normalizeViewer(viewer);
    const user = await resolveTarget(idOrUsername, PUBLIC_PROFILE_FIELDS);
    const isOwn = Boolean(v && v.id === String(user._id));
    const mod = isModerator(v);

    if (!isOwn && !mod && HIDDEN_STATUSES.includes(user.status)) {
      throw ApiError.notFound('Member not found', 'MEMBER_NOT_FOUND');
    }
    const { isBlocked, blockedMe } = await blockState(v?.id, user._id);
    if (blockedMe && !mod) {
      throw ApiError.notFound('Member not found', 'MEMBER_NOT_FOUND');
    }

    const privacy = safePrivacyFlags(user, { full: isOwn });
    if (!privacy.showLocation && !isOwn) delete user.location;
    const flags = await followFlagsFor(v?.id, [user._id]);
    const followFlags = flags.get(String(user._id));
    const presence = await profilePresence(user, v, followFlags);
    // Raw lastSeenAt never leaves the server; only the gated
    // presence.lastSeen above may.
    delete user.lastSeenAt;
    return {
      ...user,
      privacy,
      isOwn,
      isBlocked,
      ...followFlags,
      ...presence,
    };
  },

  /**
   * Username availability for the edit-profile form. Always 200 with a
   * reason (invalid/reserved/taken) so the client can render inline
   * feedback; previous usernames of other members stay reserved.
   */
  async checkUsername(username, viewer = null) {
    const v = normalizeViewer(viewer);
    const name = String(username || '').trim().toLowerCase();
    let result;
    if (!USERNAME_PATTERN.test(name)) {
      result = { username: name, valid: false, available: false, reason: 'invalid', isOwn: false };
    } else if (RESERVED_USERNAMES.has(name)) {
      result = { username: name, valid: true, available: false, reason: 'reserved', isOwn: false };
    } else {
      const rows = await User.find({
        $or: [{ username: name }, { 'usernameHistory.username': name }],
      })
        .select('_id username')
        .lean();
      const takenByOther = rows.some((r) => !v || String(r._id) !== v.id);
      const isOwn = Boolean(v && rows.some((r) => String(r._id) === v.id && r.username === name));
      result = {
        username: name,
        valid: true,
        available: !takenByOther,
        reason: takenByOther ? 'taken' : null,
        isOwn,
      };
    }
    if (v) {
      const own = await User.findById(v.id).select('username usernameChangedAt').lean();
      const next = nextUsernameChangeAt(own);
      result.canChangeUsername = !next;
      result.nextUsernameChangeAt = next;
    }
    return result;
  },

  async updateOwnProfile(userId, allowedData) {
    const update = {};
    const fields = ['fullName', 'username', 'bio', 'location', 'avatarUrl', 'coverUrl', 'interests', 'favoriteGenres', 'onboardingCompleted'];
    for (const field of fields) {
      if (allowedData[field] !== undefined) update[field] = allowedData[field];
    }
    if (allowedData.acceptGuidelines) {
      update.acceptedGuidelinesAt = new Date();
    }

    const stalePublicIds = [];
    let historyPush = null;
    const needsCurrent =
      update.username !== undefined ||
      update.avatarUrl !== undefined ||
      update.coverUrl !== undefined;
    if (needsCurrent) {
      const current = await User.findOne({ _id: userId, deletedAt: null })
        .select('username usernameChangedAt +usernameHistory +avatarPublicId +coverPublicId avatarUrl coverUrl')
        .lean();
      if (!current) throw ApiError.notFound('User not found');

      if (update.username !== undefined) {
        const name = String(update.username).trim().toLowerCase();
        if (name === current.username) {
          delete update.username; // no-op rename: no cooldown, no history
        } else {
          if (RESERVED_USERNAMES.has(name)) {
            throw ApiError.badRequest('This username is reserved', null, 'USERNAME_RESERVED');
          }
          const next = nextUsernameChangeAt(current);
          if (next) {
            throw new ApiError(429, 'Username can be changed once every 30 days', {
              code: 'USERNAME_CHANGE_COOLDOWN',
              details: { nextUsernameChangeAt: next.toISOString() },
            });
          }
          const rows = await User.find({
            $or: [{ username: name }, { 'usernameHistory.username': name }],
          })
            .select('_id')
            .lean();
          if (rows.some((r) => String(r._id) !== String(userId))) {
            throw ApiError.conflict('This username is already taken', 'USERNAME_TAKEN');
          }
          update.username = name;
          update.usernameChangedAt = new Date();
          historyPush = { username: current.username, changedAt: update.usernameChangedAt };
        }
      }

      // Direct avatar/cover URL edits (including clearing with ''):
      // keep the stored Cloudinary publicId in sync and delete the
      // replaced/removed Cloudinary image so orphans do not pile up.
      for (const kind of PROFILE_MEDIA_KINDS) {
        const urlField = `${kind}Url`;
        const publicIdField = `${kind}PublicId`;
        if (update[urlField] === undefined) continue;
        const newPublicId = ownProfilePublicIdFromUrl(update[urlField], userId);
        update[publicIdField] = newPublicId;
        const oldPublicId = current[publicIdField] || '';
        if (oldPublicId && oldPublicId !== newPublicId) stalePublicIds.push(oldPublicId);
      }
    }

    let updated;
    try {
      updated = await User.findOneAndUpdate(
        { _id: userId, deletedAt: null },
        {
          $set: update,
          ...(historyPush
            ? { $push: { usernameHistory: { $each: [historyPush], $slice: -10 } } }
            : {}),
        },
        { new: true, runValidators: true }
      )
        .select(OWN_PROFILE_FIELDS)
        .lean();
    } catch (err) {
      if (err?.code === 11000) {
        throw ApiError.conflict('This username is already taken', 'USERNAME_TAKEN');
      }
      throw err;
    }

    if (!updated) throw ApiError.notFound('User not found');
    await deleteCloudinaryQuietly(stalePublicIds);
    return { ...updated, nextUsernameChangeAt: nextUsernameChangeAt(updated) };
  },

  async updateSettings(userId, allowedPrivacy) {
    const setOps = {};
    for (const [key, val] of Object.entries(allowedPrivacy)) {
      if (typeof val === 'boolean') setOps[`privacy.${key}`] = val;
    }

    const updated = await User.findOneAndUpdate(
      { _id: userId, deletedAt: null },
      { $set: setOps },
      { new: true }
    )
      .select('privacy')
      .lean();

    if (!updated) throw ApiError.notFound('User not found');
    // Presence privacy takes effect on live sockets immediately, not on
    // the next reconnect (partners get a corrected presence:update).
    if ('privacy.showOnlineStatus' in setOps || 'privacy.showLastSeen' in setOps) {
      refreshPresenceForUser(userId).catch(() => {});
    }
    return updated.privacy;
  },

  /**
   * Upload/replace the avatar or cover image. The file goes straight
   * to Cloudinary (incoming transformation stores only the resized
   * version) and is served from Cloudinary's CDN — never proxied
   * through Render. The previous Cloudinary image is deleted.
   */
  async uploadProfileMedia(userId, file, kind) {
    if (!PROFILE_MEDIA_KINDS.includes(kind)) {
      throw ApiError.badRequest('kind must be avatar or cover', null, 'INVALID_MEDIA_KIND');
    }
    if (!file?.buffer?.length) {
      throw ApiError.badRequest('No image uploaded', null, 'NO_IMAGE');
    }
    const current = await User.findOne({ _id: userId, deletedAt: null })
      .select('+avatarPublicId +coverPublicId avatarUrl coverUrl')
      .lean();
    if (!current) throw ApiError.notFound('User not found');

    const transformation =
      kind === 'avatar'
        ? [
            { width: 512, height: 512, crop: 'fill', gravity: 'auto' },
            { quality: 'auto', fetch_format: 'auto' },
          ]
        : [
            { width: 1600, height: 600, crop: 'fill', gravity: 'auto' },
            { quality: 'auto', fetch_format: 'auto' },
          ];
    const uploaded = await cloudinaryProvider.uploadFile({
      buffer: file.buffer,
      folder: `pathshala-cbs/profiles/${userId}`,
      transformation,
    });

    const urlField = `${kind}Url`;
    const publicIdField = `${kind}PublicId`;
    let updated;
    try {
      updated = await User.findOneAndUpdate(
        { _id: userId, deletedAt: null },
        { $set: { [urlField]: uploaded.url, [publicIdField]: uploaded.publicId } },
        { new: true }
      )
        .select(OWN_PROFILE_FIELDS)
        .lean();
      if (!updated) throw ApiError.notFound('User not found');
    } catch (err) {
      await deleteCloudinaryQuietly([uploaded.publicId]);
      throw err;
    }

    const oldPublicId = current[publicIdField] || '';
    if (oldPublicId && oldPublicId !== uploaded.publicId) {
      await deleteCloudinaryQuietly([oldPublicId]);
    }
    return {
      kind,
      url: uploaded.url,
      publicId: uploaded.publicId,
      [urlField]: uploaded.url,
      user: updated,
    };
  },

  /** Remove the avatar/cover and delete its Cloudinary image. */
  async removeProfileMedia(userId, kind) {
    if (!PROFILE_MEDIA_KINDS.includes(kind)) {
      throw ApiError.badRequest('kind must be avatar or cover', null, 'INVALID_MEDIA_KIND');
    }
    const urlField = `${kind}Url`;
    const publicIdField = `${kind}PublicId`;
    const current = await User.findOne({ _id: userId, deletedAt: null })
      .select(`+${publicIdField} ${urlField}`)
      .lean();
    if (!current) throw ApiError.notFound('User not found');

    const updated = await User.findOneAndUpdate(
      { _id: userId, deletedAt: null },
      { $set: { [urlField]: '', [publicIdField]: '' } },
      { new: true }
    )
      .select(OWN_PROFILE_FIELDS)
      .lean();
    if (!updated) throw ApiError.notFound('User not found');

    await deleteCloudinaryQuietly([current[publicIdField]]);
    return { kind, removed: true, url: '', [urlField]: '', user: updated };
  },

  async toggleFollow(followerId, targetIdOrUsername) {
    const target = await resolveTarget(targetIdOrUsername, 'username status');
    const targetId = String(target._id);
    if (String(followerId) === targetId) {
      throw ApiError.badRequest('You cannot follow yourself', null, 'SELF_FOLLOW');
    }

    // Unfollow is always allowed (even if the target was since banned
    // or a block appeared) so stale follows can be cleaned up.
    const existing = await Follow.findOneAndDelete({ followerId, followingId: targetId });
    if (existing) {
      await Promise.all([
        adjustUserStat(followerId, 'followingCount', -1),
        adjustUserStat(targetId, 'followersCount', -1),
      ]);
      // Any existing direct conversation is kept but hidden/blocked by the
      // mutual-follow gate until they follow each other again.
      revokeStorageLinksBetween(followerId, targetId);
      await deleteFollowNotificationsBetween(followerId, targetId, {
        types: ['follow', 'follow_back'],
      });
      const followsMe = Boolean(
        await Follow.exists({ followerId: targetId, followingId: followerId })
      );
      return {
        following: false,
        mutual: false,
        isFollowing: false,
        followsMe,
        isMutual: false,
        followState: { isFollowing: false, followsMe, isMutual: false },
      };
    }

    if (target.status !== MEMBER_STATUS.ACTIVE) {
      throw ApiError.notFound('Member not found', 'MEMBER_NOT_FOUND');
    }
    const { isBlocked, blockedMe } = await blockState(followerId, targetId);
    if (isBlocked) {
      throw ApiError.forbidden(
        'Unblock this member before following them',
        'BLOCKED_BY_YOU'
      );
    }
    if (blockedMe) {
      throw ApiError.forbidden('You cannot follow this member', 'FOLLOW_UNAVAILABLE');
    }

    try {
      await Follow.create({ followerId, followingId: targetId });
    } catch (err) {
      if (err?.code !== 11000) throw err;
      // Concurrent follow won the race; counters/notification are the
      // winner's job — just report the stored state.
      const followsMe = Boolean(
        await Follow.exists({ followerId: targetId, followingId: followerId })
      );
      return {
        following: true,
        mutual: followsMe,
        isFollowing: true,
        followsMe,
        isMutual: followsMe,
        followState: { isFollowing: true, followsMe, isMutual: followsMe },
      };
    }
    await Promise.all([
      adjustUserStat(followerId, 'followingCount', 1),
      adjustUserStat(targetId, 'followersCount', 1),
    ]);

    const targetFollowsActor = await Follow.exists({
      followerId: targetId,
      followingId: followerId,
    });

    if (targetFollowsActor) {
      const conversationId = await celebrateMutualFollow(followerId, targetId);
      return {
        following: true,
        mutual: true,
        isFollowing: true,
        followsMe: true,
        isMutual: true,
        followState: { isFollowing: true, followsMe: true, isMutual: true },
        ...(conversationId ? { conversationId } : {}),
      };
    }

    // One-way follow: let the target know a follow-back unlocks Messenger.
    try {
      const actor = await User.findById(followerId).select('username').lean();
      await createNotification({
        recipientId: targetId,
        actorId: followerId,
        type: 'follow',
        title: 'নতুন ফলোয়ার / New follower',
        body: 'আপনাকে ফলো করেছেন — follow back করলেই Messenger-এ চ্যাট করতে পারবেন। / started following you — follow back to chat on Messenger.',
        link: actor?.username ? `/members/${actor.username}` : '',
        groupKey: `follow:${followerId}`,
      });
    } catch (err) {
      logger.error('Follow notification failed', err);
    }
    return {
      following: true,
      mutual: false,
      isFollowing: true,
      followsMe: false,
      isMutual: false,
      followState: { isFollowing: true, followsMe: false, isMutual: false },
    };
  },

  /**
   * Block/unblock a member. Blocking removes follows in BOTH
   * directions (counters decremented, guarded at zero), deletes the
   * pair's follow/follow-back notifications, and revokes shared
   * Messenger file links. Unblocking only removes the block row —
   * follows are not restored.
   */
  async toggleBlock(actorId, targetIdOrUsername) {
    const target = await resolveTarget(targetIdOrUsername, 'username status');
    const targetId = String(target._id);
    if (String(actorId) === targetId) {
      throw ApiError.badRequest('You cannot block yourself', null, 'SELF_BLOCK');
    }

    const removed = await UserBlock.findOneAndDelete({
      blockerId: actorId,
      blockedId: targetId,
    });
    if (removed) return { blocked: false, isBlocked: false };

    try {
      await UserBlock.create({ blockerId: actorId, blockedId: targetId });
    } catch (err) {
      if (err?.code !== 11000) throw err;
      // Concurrent block won; its cleanup owns counters/notifications.
      return { blocked: true, isBlocked: true, alreadyBlocked: true };
    }

    const followRows = await Follow.find({
      $or: [
        { followerId: actorId, followingId: targetId },
        { followerId: targetId, followingId: actorId },
      ],
    })
      .select('followerId followingId')
      .lean();
    if (followRows.length) {
      await Follow.deleteMany({
        $or: [
          { followerId: actorId, followingId: targetId },
          { followerId: targetId, followingId: actorId },
        ],
      });
      const tally = new Map();
      for (const row of followRows) {
        const follower = String(row.followerId);
        const following = String(row.followingId);
        tally.set(follower, {
          ...(tally.get(follower) || {}),
          followingCount: (tally.get(follower)?.followingCount || 0) + 1,
        });
        tally.set(following, {
          ...(tally.get(following) || {}),
          followersCount: (tally.get(following)?.followersCount || 0) + 1,
        });
      }
      await Promise.all(
        [...tally].flatMap(([userId, counts]) =>
          Object.entries(counts).map(([field, count]) =>
            adjustUserStat(userId, field, -count)
          )
        )
      );
    }

    await deleteFollowNotificationsBetween(actorId, targetId, {
      types: ['follow', 'follow_back'],
    });
    revokeStorageLinksBetween(actorId, targetId);
    return { blocked: true, isBlocked: true, removedFollows: followRows.length };
  },

  /** One member's reading shelves, privacy/block aware, cursor paged. */
  async listUserReadingLists(idOrUsername, viewer = null, { cursor = null, page = 1, limit = 20, shelf = '' } = {}) {
    const v = normalizeViewer(viewer);
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
    const safePage = Math.max(1, Number(page) || 1);
    const target = await resolveTarget(idOrUsername, 'username status privacy');
    await assertSubResourceVisible(target, v);

    const isOwn = Boolean(v && v.id === String(target._id));
    if (!isOwn && !isModerator(v) && target.privacy?.showReadingLists === false) {
      throw ApiError.forbidden('This member keeps their reading lists private', 'READING_LISTS_PRIVATE');
    }
    if (shelf && !SHELF_KEYS.includes(shelf)) {
      throw ApiError.badRequest('Invalid shelf', null, 'INVALID_SHELF');
    }

    const lists = await ReadingList.find({ ownerId: target._id }).lean();
    const visibleShelves = SHELF_KEYS.filter((key) => {
      if (isOwn || isModerator(v)) return true;
      const list = lists.find((l) => l.shelf === key);
      return !list || list.isPublic !== false;
    }).filter((key) => !shelf || key === shelf);

    const conditions = { ownerId: target._id, shelf: { $in: visibleShelves } };
    const [rows, total, counts] = await Promise.all([
      ReadingListItem.find({ ...conditions, ...cursorCondition(cursor) })
        .sort({ createdAt: -1, _id: -1 })
        .skip(cursor ? 0 : (safePage - 1) * safeLimit)
        .limit(safeLimit + 1)
        .lean(),
      ReadingListItem.countDocuments(conditions),
      Promise.all(
        visibleShelves.map(async (key) => [
          key,
          await ReadingListItem.countDocuments({ ownerId: target._id, shelf: key }),
        ])
      ),
    ]);

    return {
      ...pageShape({ rows, limit: safeLimit, page: safePage, cursor, total }),
      shelfCounts: Object.fromEntries(counts),
      isPrivate: false,
      owner: { id: String(target._id), username: target.username },
    };
  },

  /** One author's book reviews, block/banned aware, cursor paged. */
  async listUserReviews(idOrUsername, viewer = null, { cursor = null, page = 1, limit = 12, genre = '' } = {}) {
    const v = normalizeViewer(viewer);
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 12));
    const safePage = Math.max(1, Number(page) || 1);
    const target = await resolveTarget(idOrUsername, 'username status');
    await assertSubResourceVisible(target, v);

    const conditions = { authorId: target._id, deletedAt: null };
    if (genre) conditions.genre = String(genre).trim().toLowerCase();
    const [rows, total] = await Promise.all([
      BookReview.find({ ...conditions, ...cursorCondition(cursor) })
        .populate('authorId', 'fullName username avatarUrl')
        .sort({ createdAt: -1, _id: -1 })
        .skip(cursor ? 0 : (safePage - 1) * safeLimit)
        .limit(safeLimit + 1)
        .lean(),
      BookReview.countDocuments(conditions),
    ]);
    return pageShape({ rows, limit: safeLimit, page: safePage, cursor, total });
  },

  /**
   * Followers or following of a member, cursor paged. People in a
   * block relationship with the viewer and banned/suspended members
   * are filtered out (moderators still see banned/suspended rows).
   */
  async listFollowRelations(idOrUsername, viewer = null, { relation = 'followers', cursor = null, page = 1, limit = 20 } = {}) {
    const v = normalizeViewer(viewer);
    const safeLimit = Math.min(50, Math.max(1, Number(limit) || 20));
    const safePage = Math.max(1, Number(page) || 1);
    const target = await resolveTarget(idOrUsername, 'username status');
    await assertSubResourceVisible(target, v);

    const matchField = relation === 'following' ? 'followerId' : 'followingId';
    const personField = relation === 'following' ? 'followingId' : 'followerId';

    const [bannedIds, pendingRows, blockedIds] = await Promise.all([
      isModerator(v) ? Promise.resolve([]) : getBannedAuthorIds(),
      isModerator(v)
        ? Promise.resolve([])
        : User.find({ status: MEMBER_STATUS.PENDING, deletedAt: null })
            .select('_id')
            .limit(5000)
            .lean(),
      v ? getBlockedIds(v.id) : Promise.resolve([]),
    ]);
    const hiddenIds = [
      ...new Set([...bannedIds, ...pendingRows.map((r) => String(r._id)), ...blockedIds]),
    ].filter(
      (id) => !v || id !== v.id
    );

    const baseConditions = { [matchField]: target._id };
    if (hiddenIds.length) baseConditions[personField] = { $nin: hiddenIds };

    const [rows, total] = await Promise.all([
      Follow.find({ ...baseConditions, ...cursorCondition(cursor) })
        .sort({ createdAt: -1, _id: -1 })
        .skip(cursor ? 0 : (safePage - 1) * safeLimit)
        .limit(safeLimit + 1)
        .lean(),
      Follow.countDocuments(baseConditions),
    ]);

    const hasMore = rows.length > safeLimit;
    const pageRows = rows.slice(0, safeLimit);
    const personIds = pageRows.map((r) => String(r[personField]));
    const [users, flags] = await Promise.all([
      personIds.length
        ? User.find({
            _id: { $in: personIds },
            deletedAt: null,
            ...(isModerator(v) ? {} : { status: MEMBER_STATUS.ACTIVE }),
          })
            .select('fullName username avatarUrl bio role status stats')
            .lean()
        : Promise.resolve([]),
      followFlagsFor(v?.id, personIds),
    ]);
    const userMap = new Map(users.map((u) => [String(u._id), u]));

    const items = pageRows
      .map((row) => {
        const user = userMap.get(String(row[personField]));
        if (!user) return null; // deleted/inactive since the follow
        return {
          ...user,
          id: String(user._id),
          followedAt: row.createdAt,
          isBlocked: false,
          ...flags.get(String(user._id)),
        };
      })
      .filter(Boolean);

    return {
      items,
      total,
      page: cursor ? undefined : safePage,
      limit: safeLimit,
      hasMore,
      nextCursor:
        hasMore && pageRows.length
          ? encodeCursor([
              new Date(pageRows[pageRows.length - 1].createdAt).toISOString(),
              String(pageRows[pageRows.length - 1]._id),
            ])
          : null,
    };
  },
};
