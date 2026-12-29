import { create } from 'zustand';
import {
  challengesApi,
  normalizeNotification,
  notificationsApi,
  readingListsApi,
  reviewsApi,
  usersApi,
} from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useFeedStore } from '@/store/useFeedStore';
import {
  DEFAULT_NOTIFICATION_PREFS,
  matchesNotificationFilter,
  notificationListParams,
} from '@/utils/notifications';

/**
 * Member features backed by /api/v1/users, /reviews, /reading-lists,
 * /challenges and /notifications (Phase 12). Starts empty; pages call
 * the load* actions and render Skeleton / EmptyState / error states.
 * Directory/profile payloads carry viewer-relative follow flags
 * (isFollowing/followsMe/isMutual); loadMembers/loadProfile sync
 * followingUsernames/blockedUsernames from them (isFollowing/isBlocked)
 * so buttons survive a refresh.
 */
const RECENT_SEARCH_KEY = 'pathshala-recent-searches';

function loadRecentSearches() {
  try {
    const raw = localStorage.getItem(RECENT_SEARCH_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function saveRecentSearches(items) {
  try {
    localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(items));
  } catch {
    // storage unavailable — search history simply won't persist
  }
}

function syncBlocked(state, members) {
  const blocked = new Set(state.blockedUsernames);
  for (const m of members) {
    // Only an explicit API verdict (isBlocked true/false) syncs;
    // undefined means the payload did not report block state.
    if (!m.username || m.isBlocked == null) continue;
    if (m.isBlocked) blocked.add(m.username);
    else blocked.delete(m.username);
  }
  return [...blocked];
}

function syncFollowing(state, members) {
  const following = new Set(state.followingUsernames);
  for (const m of members) {
    if (!m.username) continue;
    if (m.isFollowing) following.add(m.username);
    else following.delete(m.username);
  }
  return [...following];
}

/* ---------------- Notification helpers ---------------- */

// Guards against out-of-order list responses (fast filter switching)
// and duplicate first-page fetches (page mount + session bootstrap).
let notificationListGeneration = 0;
let notificationFirstPageInFlight = null; // { filter, promise }

function notificationIds(idOrIds) {
  return (Array.isArray(idOrIds) ? idOrIds : [idOrIds]).filter(Boolean);
}

/**
 * Server unreadCount is authoritative whenever a payload carries it;
 * otherwise fall back to the local delta of the optimistic change.
 */
function nextUnreadCount(state, serverCount, delta = 0) {
  if (serverCount != null && Number.isFinite(Number(serverCount))) {
    return Math.max(0, Number(serverCount));
  }
  return Math.max(0, state.unreadNotificationCount + delta);
}

function payloadUnreadCount(payload) {
  const value = payload?.unreadCount ?? payload?.meta?.unreadCount;
  return value != null && Number.isFinite(Number(value)) ? Number(value) : null;
}

function payloadNotification(payload) {
  const raw = payload?.notification || payload?.item || payload;
  // A bare { id, unreadCount } sync payload is not a notification —
  // normalizing it would invent type/text and clobber the real row.
  if (!raw || typeof raw !== 'object' || !(raw._id || raw.id) || !raw.type) {
    return null;
  }
  return normalizeNotification(raw);
}

function payloadNotificationId(payload) {
  const raw =
    payload?.notificationId ??
    payload?.deletedId ??
    payload?.id ??
    payload?.notification?._id ??
    payload?.notification?.id;
  return raw ? String(raw) : '';
}

/**
 * Merge a fresh first page into the loaded list: new items land on
 * top in server order, known items update in place, and older pages
 * already loaded (the tail) are preserved.
 */
function mergeFirstPage(existing, fresh) {
  const freshById = new Map(fresh.map((n) => [n.id, n]));
  const existingIds = new Set(existing.map((n) => n.id));
  const head = fresh.filter((n) => !existingIds.has(n.id));
  const rest = existing.map((n) => {
    const updated = freshById.get(n.id);
    // Keep locally-known actor details if the fresh copy is thinner.
    return updated
      ? {
          ...n,
          ...updated,
          actorName: updated.actorName || n.actorName,
          actorAvatarUrl: updated.actorAvatarUrl || n.actorAvatarUrl,
          actors: updated.actors?.length ? updated.actors : n.actors,
        }
      : n;
  });
  return [...head, ...rest];
}

function applyFollowResult(set, username, result) {
  set((state) => {
    const wasFollowing = state.followingUsernames.includes(username);
    const delta = result.following === wasFollowing ? 0 : result.following ? 1 : -1;
    const bump = (m, key) =>
      delta && m.stats?.[key] != null
        ? {
            ...m,
            [key]: Math.max(0, (m[key] ?? m.stats[key]) + delta),
            stats: { ...m.stats, [key]: Math.max(0, m.stats[key] + delta) },
          }
        : m;
    return {
      followingUsernames: result.following
        ? [...new Set([...state.followingUsernames, username])]
        : state.followingUsernames.filter((u) => u !== username),
      members: state.members.map((m) => {
        if (m.username === username) {
          return bump(
            { ...m, isFollowing: result.following, isMutual: Boolean(result.mutual) },
            'followersCount'
          );
        }
        if (m.username === state.currentUsername) return bump(m, 'followingCount');
        return m;
      }),
    };
  });
}

export const useMemberStore = create((set, get) => ({
  currentUsername: useAuthStore.getState().user?.username || '',
  members: [],
  followingUsernames: [],
  blockedUsernames: [],
  bookReviews: [],
  reviewsMeta: { page: 1, hasMore: false, total: 0, params: {}, isLoadingMore: false },
  readingLists: [],
  challenges: [],
  notifications: [],
  unreadNotificationCount: 0,
  notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS },
  // Pagination/view state for the notifications list. `filter` is the
  // active tab; cursor wins over page once the backend provides one.
  notificationsMeta: {
    filter: 'all',
    nextCursor: null,
    page: 1,
    hasMore: false,
    total: null,
    isLoading: false,
    isLoadingMore: false,
    hasLoaded: false,
    error: null,
    loadMoreError: null,
  },
  recentSearches: loadRecentSearches(),
  isLoading: false,
  error: null,

  loadMembers: async (params = {}) => {
    set({ isLoading: true, error: null });
    try {
      const { items } = await usersApi.list({ page: 1, limit: 50, ...params });
      const me = useAuthStore.getState().user;
      const withMe =
        me && !items.some((m) => m.id === me.id) ? [me, ...items] : items;
      // Replace so search/filter results are never polluted by the
      // previous query; profile pages load their member separately.
      set((state) => ({
        members: withMe,
        followingUsernames: syncFollowing(state, items),
        blockedUsernames: syncBlocked(state, items),
        isLoading: false,
      }));
      return items;
    } catch (error) {
      set({ isLoading: false, error });
      throw error;
    }
  },

  loadProfile: async (idOrUsername) => {
    const profile = await usersApi.getProfile(idOrUsername);
    set((state) => ({
      members: state.members.some((m) => m.id === profile.id)
        ? state.members.map((m) => (m.id === profile.id ? { ...m, ...profile } : m))
        : [profile, ...state.members],
      followingUsernames: syncFollowing(state, [profile]),
      blockedUsernames: syncBlocked(state, [profile]),
    }));
    return profile;
  },

  loadReviews: async (params = {}) => {
    set({ isLoading: true, error: null });
    try {
      const result = await reviewsApi.list({ page: 1, limit: 12, ...params });
      set({
        bookReviews: result.items,
        reviewsMeta: {
          page: result.page || 1,
          hasMore: Boolean(result.hasMore),
          total: result.total ?? result.items.length,
          params,
          isLoadingMore: false,
        },
        isLoading: false,
      });
      return result.items;
    } catch (error) {
      set({ isLoading: false, error });
      throw error;
    }
  },

  loadMoreReviews: async () => {
    const meta = get().reviewsMeta;
    if (!meta.hasMore || meta.isLoadingMore) return [];
    set({ reviewsMeta: { ...meta, isLoadingMore: true } });
    try {
      const result = await reviewsApi.list({
        page: meta.page + 1,
        limit: 12,
        ...meta.params,
      });
      set((state) => {
        const known = new Set(state.bookReviews.map((r) => r.id));
        return {
          bookReviews: [
            ...state.bookReviews,
            ...result.items.filter((r) => !known.has(r.id)),
          ],
          reviewsMeta: {
            ...state.reviewsMeta,
            page: result.page || meta.page + 1,
            hasMore: Boolean(result.hasMore),
            total: result.total ?? state.reviewsMeta.total,
            isLoadingMore: false,
          },
        };
      });
      return result.items;
    } catch (error) {
      set((state) => ({
        reviewsMeta: { ...state.reviewsMeta, isLoadingMore: false },
        error,
      }));
      throw error;
    }
  },

  loadReadingLists: async () => {
    const items = await readingListsApi.mine(get().currentUsername);
    set({ readingLists: items });
    return items;
  },

  loadChallenges: async () => {
    set({ isLoading: true, error: null });
    try {
      const items = await challengesApi.list();
      // Server merges the viewer's joined/progress, so reloads keep
      // the real state (no session-only preservation needed).
      set({ challenges: items, isLoading: false });
      return items;
    } catch (error) {
      set({ isLoading: false, error });
      throw error;
    }
  },

  /**
   * Load the first page for a filter tab (replacing the list).
   * Concurrent calls for the same filter share one request; a stale
   * response from a previous tab never overwrites the current one.
   */
  loadNotifications: async ({ filter = 'all' } = {}) => {
    if (notificationFirstPageInFlight?.filter === filter) {
      return notificationFirstPageInFlight.promise;
    }
    const generation = ++notificationListGeneration;
    set((state) => ({
      notificationsMeta: {
        ...state.notificationsMeta,
        filter,
        isLoading: true,
        isLoadingMore: false,
        error: null,
        loadMoreError: null,
      },
    }));
    const promise = (async () => {
      try {
        const result = await notificationsApi.list(notificationListParams(filter));
        if (generation !== notificationListGeneration) return get().notifications;
        set((state) => ({
          notifications: result.items,
          unreadNotificationCount: nextUnreadCount(
            state,
            result.unreadCount,
            // Legacy payload without a count: trust the loaded page
            // only when it is the whole (unfiltered) list.
            filter === 'all' && !result.hasMore
              ? result.items.filter((n) => !n.isRead).length -
                  state.unreadNotificationCount
              : 0
          ),
          notificationsMeta: {
            filter,
            nextCursor: result.nextCursor || null,
            page: result.page || 1,
            hasMore: Boolean(result.hasMore),
            total: result.total ?? null,
            isLoading: false,
            isLoadingMore: false,
            hasLoaded: true,
            error: null,
            loadMoreError: null,
          },
        }));
        return result.items;
      } catch (error) {
        if (generation === notificationListGeneration) {
          set((state) => ({
            notificationsMeta: {
              ...state.notificationsMeta,
              isLoading: false,
              error,
            },
          }));
        }
        throw error;
      } finally {
        if (notificationFirstPageInFlight?.promise === promise) {
          notificationFirstPageInFlight = null;
        }
      }
    })();
    notificationFirstPageInFlight = { filter, promise };
    return promise;
  },

  /** Append the next cursor/page chunk (deduped by id). */
  loadMoreNotifications: async () => {
    const meta = get().notificationsMeta;
    if (!meta.hasMore || meta.isLoading || meta.isLoadingMore) {
      return get().notifications;
    }
    const generation = notificationListGeneration;
    set((state) => ({
      notificationsMeta: {
        ...state.notificationsMeta,
        isLoadingMore: true,
        loadMoreError: null,
      },
    }));
    try {
      const result = await notificationsApi.list(
        notificationListParams(meta.filter, {
          cursor: meta.nextCursor,
          page: meta.nextCursor ? null : meta.page + 1,
        })
      );
      if (generation !== notificationListGeneration) return get().notifications;
      set((state) => {
        const known = new Set(state.notifications.map((n) => n.id));
        const appended = result.items.filter((n) => !known.has(n.id));
        return {
          notifications: [...state.notifications, ...appended],
          unreadNotificationCount: nextUnreadCount(state, result.unreadCount),
          notificationsMeta: {
            ...state.notificationsMeta,
            nextCursor: result.nextCursor || null,
            page: result.page || state.notificationsMeta.page + 1,
            // A page that adds nothing new means we are done, even
            // if a legacy backend keeps claiming hasMore.
            hasMore: Boolean(result.hasMore) && appended.length > 0,
            total: result.total ?? state.notificationsMeta.total,
            isLoadingMore: false,
            loadMoreError: null,
          },
        };
      });
      return get().notifications;
    } catch (error) {
      if (generation === notificationListGeneration) {
        set((state) => ({
          notificationsMeta: {
            ...state.notificationsMeta,
            isLoadingMore: false,
            loadMoreError: error,
          },
        }));
      }
      throw error;
    }
  },

  /**
   * Silent first-page refresh for the current tab (poll fallback,
   * filling in an unpopulated socket actor). Merges instead of
   * replacing so loaded older pages and scroll position survive.
   */
  refreshNotifications: async () => {
    if (get().notificationsMeta.isLoading) return get().notifications;
    const { filter } = get().notificationsMeta;
    const generation = notificationListGeneration;
    const result = await notificationsApi.list(notificationListParams(filter));
    if (generation !== notificationListGeneration) return get().notifications;
    set((state) => ({
      notifications: mergeFirstPage(state.notifications, result.items),
      unreadNotificationCount: nextUnreadCount(state, result.unreadCount),
      notificationsMeta: {
        ...state.notificationsMeta,
        // Only adopt pagination when nothing older is loaded yet;
        // otherwise the stored cursor still points past the tail.
        ...(state.notifications.length <= result.items.length
          ? {
              nextCursor: result.nextCursor || null,
              page: result.page || 1,
              hasMore: Boolean(result.hasMore),
            }
          : {}),
        hasLoaded: true,
        error: null,
      },
    }));
    return get().notifications;
  },

  /** Badge-only sync via GET /notifications/unread-count. */
  syncUnreadCount: async () => {
    const count = await notificationsApi.unreadCount();
    if (count != null) set({ unreadNotificationCount: count });
    return count;
  },

  loadNotificationPrefs: async () => {
    const prefs = await notificationsApi.getPreferences();
    // Server values win; keys a legacy backend does not know yet keep
    // their local (session) value instead of snapping back.
    set((state) => ({
      notificationPrefs: { ...state.notificationPrefs, ...prefs },
    }));
    return get().notificationPrefs;
  },

  updateOwnProfile: async (updates) => {
    const { avatarUrl, coverUrl, ...rest } = updates;
    const payload = { ...rest };
    // Blob previews cannot be persisted; real URLs and explicit
    // '' (photo removed) go to the API.
    if (avatarUrl !== undefined && !String(avatarUrl).startsWith('blob:')) {
      payload.avatarUrl = avatarUrl;
    }
    if (coverUrl !== undefined && !String(coverUrl).startsWith('blob:')) {
      payload.coverUrl = coverUrl;
    }
    const previousUsername = get().currentUsername;
    const user = await usersApi.updateProfile(payload);
    useAuthStore.getState().setUser({ ...useAuthStore.getState().user, ...user });
    const renamed = user.username && previousUsername && user.username !== previousUsername;
    const rename = (list) =>
      renamed ? list.map((u) => (u === previousUsername ? user.username : u)) : list;
    set((state) => ({
      members: state.members.some((m) => m.id === user.id)
        ? state.members.map((m) => (m.id === user.id ? { ...m, ...user } : m))
        : [user, ...state.members],
      currentUsername: user.username || state.currentUsername,
      followingUsernames: rename(state.followingUsernames),
      blockedUsernames: rename(state.blockedUsernames),
      // Cached rows keyed by the old username must follow the rename.
      bookReviews: state.bookReviews.map((r) =>
        String(r.reviewerId) === String(user.id) || r.reviewerUsername === previousUsername
          ? { ...r, reviewerUsername: user.username, reviewerName: user.fullName }
          : r
      ),
      readingLists: renamed
        ? state.readingLists.map((item) =>
            item.ownerUsername === previousUsername
              ? { ...item, ownerUsername: user.username }
              : item
          )
        : state.readingLists,
      notifications: state.notifications.map((n) => ({
        ...n,
        actorUsername: n.actorUsername === previousUsername ? user.username : n.actorUsername,
        actors: (n.actors || []).map((actor) =>
          actor.username === previousUsername ? { ...actor, username: user.username } : actor
        ),
      })),
    }));
    // Post/comment author copies across every feed slice.
    useFeedStore.getState().syncAuthorProfile(user);
    return user;
  },

  /** Returns { following, mutual, conversationId? } from the backend. */
  toggleFollow: async (username, memberHint = null) => {
    // memberHint covers rows not in the members cache yet (followers /
    // following modal); seed the cache so counts/flags stay in sync.
    let target = get().members.find((m) => m.username === username);
    if (!target && memberHint?.id) {
      target = memberHint;
      set((state) => ({ members: [...state.members, memberHint] }));
    }
    if (!target || username === get().currentUsername) return null;
    const result = await usersApi.toggleFollow(target.id);
    applyFollowResult(set, username, result);
    return result;
  },

  /** Same, by id (notification follow-back, member may not be loaded). */
  toggleFollowById: async (id, username = '') => {
    if (!id) return null;
    const result = await usersApi.toggleFollow(id);
    if (username) applyFollowResult(set, username, result);
    return result;
  },

  toggleBlock: async (username) => {
    const target = get().members.find((m) => m.username === username);
    if (!target || username === get().currentUsername) return null;
    const wasFollowing =
      Boolean(target.isFollowing) || get().followingUsernames.includes(username);
    const followedMe = Boolean(target.followsMe);
    const { blocked } = await usersApi.toggleBlock(target.id);
    // Blocking deletes both follow directions server-side, so mirror
    // the counter changes immediately (guarded at 0, like the
    // backend): target loses a follower/following, and so does the
    // viewer. Unblocking restores no follows, so counts stay.
    const dec = (m, key, by) =>
      blocked && by && m.stats?.[key] != null
        ? {
            ...m,
            [key]: Math.max(0, (m[key] ?? m.stats[key]) - 1),
            stats: { ...m.stats, [key]: Math.max(0, m.stats[key] - 1) },
          }
        : m;
    set((state) => ({
      blockedUsernames: blocked
        ? [...new Set([...state.blockedUsernames, username])]
        : state.blockedUsernames.filter((u) => u !== username),
      followingUsernames: blocked
        ? state.followingUsernames.filter((u) => u !== username)
        : state.followingUsernames,
      members: state.members.map((m) => {
        if (m.username === username) {
          let next = {
            ...m,
            isBlocked: blocked,
            ...(blocked
              ? { isFollowing: false, followsMe: false, isMutual: false }
              : {}),
          };
          next = dec(next, 'followersCount', wasFollowing);
          next = dec(next, 'followingCount', followedMe);
          return next;
        }
        if (m.username === state.currentUsername) {
          let next = dec(m, 'followingCount', wasFollowing);
          next = dec(next, 'followersCount', followedMe);
          return next;
        }
        return m;
      }),
    }));
    // Reconcile with authoritative server counts/flags in the
    // background (a blocked profile still renders for unblock).
    get().loadProfile(username).catch(() => {});
    return blocked;
  },

  addBookReview: async ({ bookTitle, author, genre, rating, review, readingExperience, coverUrl, coverPublicId }) => {
    const created = await reviewsApi.create({
      bookTitle,
      bookAuthor: author,
      genre: (genre || 'novel').toLowerCase(),
      rating: Number(rating),
      review,
      readingExperience: readingExperience || '',
      ...(coverUrl ? { coverUrl } : {}),
      ...(coverPublicId ? { coverPublicId } : {}),
    });
    const me = useAuthStore.getState().user;
    const withReviewer = me
      ? { ...created, reviewerUsername: me.username, reviewerName: me.fullName }
      : created;
    set((state) => ({ bookReviews: [withReviewer, ...state.bookReviews] }));
    return withReviewer;
  },

  deleteBookReview: async (id) => {
    await reviewsApi.remove(id);
    set((state) => ({
      bookReviews: state.bookReviews.filter((r) => r.id !== id),
      reviewsMeta: {
        ...state.reviewsMeta,
        total: Math.max(0, state.reviewsMeta.total - 1),
      },
    }));
  },

  addReadingListItem: async ({ title, author, genre, shelf }) => {
    const item = await readingListsApi.add(
      { title, author, genre: (genre || 'novel').toLowerCase(), shelf },
      get().currentUsername
    );
    set((state) => ({ readingLists: [item, ...state.readingLists] }));
    return item;
  },

  moveReadingListItem: async (id, nextShelf) => {
    const item = await readingListsApi.move(id, nextShelf, get().currentUsername);
    set((state) => ({
      readingLists: state.readingLists.map((i) => (i.id === id ? item : i)),
    }));
    return item;
  },

  removeReadingListItem: async (id) => {
    await readingListsApi.remove(id);
    set((state) => ({
      readingLists: state.readingLists.filter((item) => item.id !== id),
    }));
  },

  toggleChallengeJoin: async (challengeId) => {
    const { joined, progress } = await challengesApi.toggleJoin(challengeId);
    set((state) => ({
      challenges: state.challenges.map((ch) =>
        ch.id === challengeId
          ? {
              ...ch,
              joined,
              participants: Math.max(0, ch.participants + (joined ? 1 : -1)),
              progress: joined ? (progress ?? ch.progress) : 0,
            }
          : ch
      ),
    }));
    return joined;
  },

  updateChallengeProgress: async (challengeId, delta) => {
    const challenge = get().challenges.find((ch) => ch.id === challengeId);
    if (!challenge || !challenge.joined) return null;
    const next = Math.min(challenge.target, Math.max(0, challenge.progress + delta));
    const participation = await challengesApi.updateProgress(challengeId, next);
    set((state) => ({
      challenges: state.challenges.map((ch) =>
        ch.id === challengeId ? { ...ch, progress: participation.progress ?? next } : ch
      ),
    }));
    return participation;
  },

  /**
   * Optimistic read/unread for one id or a whole display group.
   * Failed ids roll back individually; the server unreadCount, when
   * returned, replaces the local delta math.
   */
  setNotificationsRead: async (idOrIds, isRead) => {
    const ids = notificationIds(idOrIds);
    if (ids.length === 0) return;
    const before = get().notifications;
    const changed = before.filter((n) => ids.includes(n.id) && n.isRead !== isRead);
    const delta = changed.length * (isRead ? -1 : 1);
    set((state) => ({
      notifications: state.notifications.map((n) =>
        ids.includes(n.id) ? { ...n, isRead } : n
      ),
      unreadNotificationCount: nextUnreadCount(state, null, delta),
    }));
    const request = isRead ? notificationsApi.markRead : notificationsApi.markUnread;
    const results = await Promise.allSettled(ids.map((id) => request(id)));
    const failedIds = ids.filter((_, i) => results[i].status === 'rejected');
    const serverCount = results
      .map((r) => (r.status === 'fulfilled' ? r.value?.unreadCount : null))
      .filter((v) => v != null)
      .pop();
    if (failedIds.length > 0) {
      const rollbackDelta =
        before.filter((n) => failedIds.includes(n.id) && n.isRead !== isRead)
          .length * (isRead ? 1 : -1);
      set((state) => ({
        notifications: state.notifications.map((n) => {
          const original = before.find((b) => b.id === n.id);
          return failedIds.includes(n.id) && original
            ? { ...n, isRead: original.isRead }
            : n;
        }),
        unreadNotificationCount: nextUnreadCount(state, serverCount, rollbackDelta),
      }));
      throw results.find((r) => r.status === 'rejected').reason;
    }
    if (serverCount != null) {
      set((state) => ({
        unreadNotificationCount: nextUnreadCount(state, serverCount),
      }));
    }
  },

  markNotificationRead: async (idOrIds) =>
    get().setNotificationsRead(idOrIds, true),

  markNotificationUnread: async (idOrIds) =>
    get().setNotificationsRead(idOrIds, false),

  markAllNotificationsRead: async () => {
    const before = get().notifications;
    const beforeCount = get().unreadNotificationCount;
    set((state) => ({
      notifications: state.notifications.map((n) => ({ ...n, isRead: true })),
      unreadNotificationCount: 0,
    }));
    try {
      const result = await notificationsApi.markAllRead();
      set((state) => ({
        unreadNotificationCount: nextUnreadCount(state, result?.unreadCount),
      }));
      return result;
    } catch (error) {
      set({ notifications: before, unreadNotificationCount: beforeCount });
      throw error;
    }
  },

  /** Optimistic delete (one id or a display group) with rollback. */
  deleteNotification: async (idOrIds) => {
    const ids = notificationIds(idOrIds);
    if (ids.length === 0) return;
    const before = get().notifications;
    const removedUnread = before.filter(
      (n) => ids.includes(n.id) && !n.isRead
    ).length;
    set((state) => ({
      notifications: state.notifications.filter((n) => !ids.includes(n.id)),
      unreadNotificationCount: nextUnreadCount(state, null, -removedUnread),
    }));
    const results = await Promise.allSettled(
      ids.map((id) => notificationsApi.remove(id))
    );
    const failedIds = ids.filter((_, i) => results[i].status === 'rejected');
    const serverCount = results
      .map((r) => (r.status === 'fulfilled' ? r.value?.unreadCount : null))
      .filter((v) => v != null)
      .pop();
    if (failedIds.length > 0) {
      // Restore failed rows at their original positions.
      set((state) => {
        const restored = [...state.notifications];
        before.forEach((item, index) => {
          if (failedIds.includes(item.id)) {
            restored.splice(Math.min(index, restored.length), 0, item);
          }
        });
        const restoredUnread = before.filter(
          (n) => failedIds.includes(n.id) && !n.isRead
        ).length;
        return {
          notifications: restored,
          unreadNotificationCount: nextUnreadCount(
            state,
            serverCount,
            restoredUnread
          ),
        };
      });
      throw results.find((r) => r.status === 'rejected').reason;
    }
    if (serverCount != null) {
      set((state) => ({
        unreadNotificationCount: nextUnreadCount(state, serverCount),
      }));
    }
  },

  /**
   * Optimistic clear-read (DELETE /notifications/read) with full
   * rollback. Unread rows and the badge count stay; the cursor is
   * keyset-based, so pagination remains valid after removal.
   */
  clearReadNotifications: async () => {
    const before = get().notifications;
    const beforeMeta = get().notificationsMeta;
    set((state) => ({
      notifications: state.notifications.filter((n) => !n.isRead),
      notificationsMeta: {
        ...state.notificationsMeta,
        total:
          state.notificationsMeta.total != null
            ? state.unreadNotificationCount
            : null,
        loadMoreError: null,
      },
    }));
    try {
      const result = await notificationsApi.clearRead();
      set((state) => ({
        unreadNotificationCount: nextUnreadCount(state, result?.unreadCount),
      }));
      return result;
    } catch (error) {
      set({ notifications: before, notificationsMeta: beforeMeta });
      throw error;
    }
  },

  /** Optimistic preference toggle with rollback on failure. */
  updateNotificationPrefs: async (patch) => {
    const before = get().notificationPrefs;
    set({ notificationPrefs: { ...before, ...patch } });
    try {
      const prefs = await notificationsApi.updatePreferences(patch);
      // Merge, never replace: categories the server does not echo
      // (legacy backend) keep the value the user just chose.
      set((state) => ({
        notificationPrefs: { ...state.notificationPrefs, ...prefs },
      }));
      return get().notificationPrefs;
    } catch (error) {
      set({ notificationPrefs: before });
      throw error;
    }
  },

  /* -------- Realtime sync (socket notification:* events) -------- */

  /**
   * Insert a realtime notification, deduped by id and by server
   * groupKey (an aggregated row updates in place). Returns
   * { inserted, needsActorRefresh } — the latter when the socket
   * payload's actor was not populated and a merge-refresh should
   * fill in the name/avatar.
   */
  applyNotificationNew: (payload) => {
    const incoming = payloadNotification(payload);
    if (!incoming?.id) return { inserted: false, needsActorRefresh: false };
    const serverCount = payloadUnreadCount(payload);
    let inserted = false;
    set((state) => {
      const existing =
        state.notifications.find((n) => n.id === incoming.id) ||
        (incoming.groupKey
          ? state.notifications.find((n) => n.groupKey === incoming.groupKey)
          : null);
      if (existing) {
        const merged = {
          ...existing,
          ...incoming,
          id: existing.id,
          actorName: incoming.actorName || existing.actorName,
          actorUsername: incoming.actorUsername || existing.actorUsername,
          actorAvatarUrl: incoming.actorAvatarUrl || existing.actorAvatarUrl,
          snippet: incoming.snippet || existing.snippet,
          actors: incoming.actors?.length ? incoming.actors : existing.actors,
        };
        const delta =
          (merged.isRead ? 0 : 1) - (existing.isRead ? 0 : 1);
        return {
          notifications: state.notifications.map((n) =>
            n.id === existing.id ? merged : n
          ),
          unreadNotificationCount: nextUnreadCount(state, serverCount, delta),
        };
      }
      inserted = true;
      const matches = matchesNotificationFilter(
        incoming,
        state.notificationsMeta.filter
      );
      return {
        notifications: matches
          ? [incoming, ...state.notifications]
          : state.notifications,
        unreadNotificationCount: nextUnreadCount(
          state,
          serverCount,
          incoming.isRead ? 0 : 1
        ),
      };
    });
    return { inserted, needsActorRefresh: inserted && !incoming.actorName };
  },

  /** notification:updated — upsert without double-counting unread. */
  applyNotificationUpdated: (payload) => get().applyNotificationNew(payload),

  /** notification:read — idempotent against our own optimistic echo. */
  applyNotificationRead: (payload) => {
    const incoming = payloadNotification(payload);
    const id = incoming?.id || payloadNotificationId(payload);
    if (!id) return;
    const serverCount = payloadUnreadCount(payload);
    set((state) => {
      const existing = state.notifications.find((n) => n.id === id);
      // Unknown id: another device read a row we have not loaded.
      // Already-read row: echo of our own optimistic action.
      const delta = !existing ? -1 : existing.isRead ? 0 : -1;
      return {
        notifications: state.notifications.map((n) =>
          n.id === id
            ? {
                ...n,
                ...(incoming || {}),
                id: n.id,
                isRead: true,
                actorName: incoming?.actorName || n.actorName,
                actorUsername: incoming?.actorUsername || n.actorUsername,
                actorAvatarUrl: incoming?.actorAvatarUrl || n.actorAvatarUrl,
                snippet: incoming?.snippet || n.snippet,
                actors: incoming?.actors?.length ? incoming.actors : n.actors,
              }
            : n
        ),
        unreadNotificationCount: nextUnreadCount(state, serverCount, delta),
      };
    });
  },

  /** notification:unread — mirror of applyNotificationRead. */
  applyNotificationUnread: (payload) => {
    const incoming = payloadNotification(payload);
    const id = incoming?.id || payloadNotificationId(payload);
    if (!id) return;
    const serverCount = payloadUnreadCount(payload);
    set((state) => {
      const existing = state.notifications.find((n) => n.id === id);
      const delta = !existing ? 1 : existing.isRead ? 1 : 0;
      return {
        notifications: state.notifications.map((n) =>
          n.id === id
            ? {
                ...n,
                ...(incoming || {}),
                id: n.id,
                isRead: false,
                actorName: incoming?.actorName || n.actorName,
                actorUsername: incoming?.actorUsername || n.actorUsername,
                actorAvatarUrl: incoming?.actorAvatarUrl || n.actorAvatarUrl,
                snippet: incoming?.snippet || n.snippet,
                actors: incoming?.actors?.length ? incoming.actors : n.actors,
              }
            : n
        ),
        unreadNotificationCount: nextUnreadCount(state, serverCount, delta),
      };
    });
  },

  /** notification:read-all */
  applyNotificationsReadAll: (payload) => {
    const serverCount = payloadUnreadCount(payload);
    set((state) => ({
      notifications: state.notifications.map((n) => ({ ...n, isRead: true })),
      unreadNotificationCount: nextUnreadCount(state, serverCount, -state.unreadNotificationCount),
    }));
  },

  /**
   * notification:cleared — { cleared: true, scope: 'read' } removes
   * read rows only; scope 'all' (or a bare all/clearAll flag) wipes
   * the list. Idempotent against our own optimistic clear.
   */
  applyNotificationsCleared: (payload) => {
    const serverCount = payloadUnreadCount(payload);
    if (payload?.scope === 'read') {
      set((state) => ({
        notifications: state.notifications.filter((n) => !n.isRead),
        unreadNotificationCount: nextUnreadCount(state, serverCount),
      }));
      return;
    }
    notificationListGeneration += 1;
    set((state) => ({
      notifications: [],
      unreadNotificationCount: nextUnreadCount(
        state,
        serverCount,
        -state.unreadNotificationCount
      ),
      notificationsMeta: {
        ...state.notificationsMeta,
        nextCursor: null,
        page: 1,
        hasMore: false,
        total: 0,
        isLoading: false,
        isLoadingMore: false,
      },
    }));
  },

  /** notification:deleted — single row (cleared payloads delegate). */
  applyNotificationDeleted: (payload) => {
    const serverCount = payloadUnreadCount(payload);
    if (payload?.all || payload?.cleared || payload?.clearAll) {
      get().applyNotificationsCleared(payload);
      return;
    }
    const id = payloadNotificationId(payload);
    if (!id) return;
    set((state) => {
      const existing = state.notifications.find((n) => n.id === id);
      // Only adjust the badge when we know the row was unread (or
      // the payload says so); our own optimistic delete already did.
      const wasUnread =
        existing != null
          ? !existing.isRead
          : payload?.isRead === false || payload?.wasUnread === true;
      return {
        notifications: state.notifications.filter((n) => n.id !== id),
        unreadNotificationCount: nextUnreadCount(
          state,
          serverCount,
          wasUnread ? -1 : 0
        ),
      };
    });
  },

  addSearchHistory: (query) => {
    const trimmed = query.trim();
    if (!trimmed) return;
    set((state) => {
      const recentSearches = [
        trimmed,
        ...state.recentSearches.filter((item) => item !== trimmed),
      ].slice(0, 6);
      saveRecentSearches(recentSearches);
      return { recentSearches };
    });
  },

  removeSearchHistory: (query) => {
    set((state) => {
      const recentSearches = state.recentSearches.filter((item) => item !== query);
      saveRecentSearches(recentSearches);
      return { recentSearches };
    });
  },
}));

useAuthStore.subscribe((state) => {
  const username = state.user?.username || '';
  const previousUsername = useMemberStore.getState().currentUsername;
  if (previousUsername && previousUsername !== username) {
    // A different (or signed-out) user must never see the previous
    // user's notifications or unread badge.
    notificationListGeneration += 1;
    notificationFirstPageInFlight = null;
    useMemberStore.setState((prev) => ({
      currentUsername: username,
      notifications: [],
      unreadNotificationCount: 0,
      notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS },
      notificationsMeta: {
        ...prev.notificationsMeta,
        filter: 'all',
        nextCursor: null,
        page: 1,
        hasMore: false,
        total: null,
        isLoading: false,
        isLoadingMore: false,
        hasLoaded: false,
        error: null,
        loadMoreError: null,
      },
    }));
  } else if (previousUsername !== username) {
    useMemberStore.setState({ currentUsername: username });
  }
});
