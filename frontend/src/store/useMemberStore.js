import { create } from 'zustand';
import {
  challengesApi,
  notificationsApi,
  readingListsApi,
  reviewsApi,
  usersApi,
} from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';

/**
 * Member features backed by /api/v1/users, /reviews, /reading-lists,
 * /challenges and /notifications (Phase 12). Starts empty; pages call
 * the load* actions and render Skeleton / EmptyState / error states.
 * Directory/profile payloads carry viewer-relative follow flags
 * (isFollowing/followsMe/isMutual); loadMembers/loadProfile sync
 * followingUsernames from them so buttons survive a refresh. Block state
 * remains session-known only.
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

function syncFollowing(state, members) {
  const following = new Set(state.followingUsernames);
  for (const m of members) {
    if (!m.username) continue;
    if (m.isFollowing) following.add(m.username);
    else following.delete(m.username);
  }
  return [...following];
}

function applyFollowResult(set, username, result) {
  set((state) => ({
    followingUsernames: result.following
      ? [...new Set([...state.followingUsernames, username])]
      : state.followingUsernames.filter((u) => u !== username),
    members: state.members.map((m) =>
      m.username === username
        ? { ...m, isFollowing: result.following, isMutual: Boolean(result.mutual) }
        : m
    ),
  }));
}

export const useMemberStore = create((set, get) => ({
  currentUsername: useAuthStore.getState().user?.username || '',
  members: [],
  followingUsernames: [],
  blockedUsernames: [],
  bookReviews: [],
  readingLists: [],
  challenges: [],
  notifications: [],
  unreadNotificationCount: 0,
  notificationPrefs: {
    inAppReactions: true,
    inAppComments: true,
    inAppMessages: true,
    inAppAnnouncements: true,
    emailDigest: false,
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
    }));
    return profile;
  },

  loadReviews: async (params = {}) => {
    set({ isLoading: true, error: null });
    try {
      const { items } = await reviewsApi.list({ page: 1, limit: 50, ...params });
      set({ bookReviews: items, isLoading: false });
      return items;
    } catch (error) {
      set({ isLoading: false, error });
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
      set((state) => ({
        // Preserve session-known joined/progress across reloads.
        challenges: items.map((ch) => {
          const known = state.challenges.find((c) => c.id === ch.id);
          return known ? { ...ch, joined: known.joined, progress: known.progress } : ch;
        }),
        isLoading: false,
      }));
      return items;
    } catch (error) {
      set({ isLoading: false, error });
      throw error;
    }
  },

  loadNotifications: async () => {
    const { items, unreadCount } = await notificationsApi.list({ page: 1, limit: 50 });
    set({
      notifications: items,
      unreadNotificationCount:
        unreadCount ?? items.filter((n) => !n.isRead).length,
    });
    return items;
  },

  loadNotificationPrefs: async () => {
    const prefs = await notificationsApi.getPreferences();
    set({ notificationPrefs: prefs });
    return prefs;
  },

  updateOwnProfile: async (updates) => {
    const { avatarUrl, coverUrl, ...rest } = updates;
    const payload = { ...rest };
    // Blob previews cannot be persisted; only real URLs go to the API.
    if (avatarUrl && !avatarUrl.startsWith('blob:')) payload.avatarUrl = avatarUrl;
    if (coverUrl && !coverUrl.startsWith('blob:')) payload.coverUrl = coverUrl;
    const user = await usersApi.updateProfile(payload);
    useAuthStore.getState().setUser({ ...useAuthStore.getState().user, ...user });
    set((state) => ({
      members: state.members.map((m) => (m.id === user.id ? { ...m, ...user } : m)),
      currentUsername: user.username || state.currentUsername,
    }));
    return user;
  },

  /** Returns { following, mutual, conversationId? } from the backend. */
  toggleFollow: async (username) => {
    const target = get().members.find((m) => m.username === username);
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
    const { blocked } = await usersApi.toggleBlock(target.id);
    set((state) => ({
      blockedUsernames: blocked
        ? [...new Set([...state.blockedUsernames, username])]
        : state.blockedUsernames.filter((u) => u !== username),
      followingUsernames: blocked
        ? state.followingUsernames.filter((u) => u !== username)
        : state.followingUsernames,
    }));
    return blocked;
  },

  addBookReview: async ({ bookTitle, author, genre, rating, review, readingExperience, coverUrl }) => {
    const created = await reviewsApi.create({
      bookTitle,
      bookAuthor: author,
      genre: (genre || 'novel').toLowerCase(),
      rating: Number(rating),
      review,
      readingExperience: readingExperience || '',
      ...(coverUrl ? { coverUrl } : {}),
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
    set((state) => ({ bookReviews: state.bookReviews.filter((r) => r.id !== id) }));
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
    const { joined } = await challengesApi.toggleJoin(challengeId);
    set((state) => ({
      challenges: state.challenges.map((ch) =>
        ch.id === challengeId
          ? {
              ...ch,
              joined,
              participants: Math.max(0, ch.participants + (joined ? 1 : -1)),
              progress: joined ? ch.progress : 0,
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

  markNotificationRead: async (id) => {
    await notificationsApi.markRead(id);
    set((state) => ({
      notifications: state.notifications.map((n) =>
        n.id === id ? { ...n, isRead: true } : n
      ),
      unreadNotificationCount: Math.max(0, state.unreadNotificationCount - 1),
    }));
  },

  markAllNotificationsRead: async () => {
    await notificationsApi.markAllRead();
    set((state) => ({
      notifications: state.notifications.map((n) => ({ ...n, isRead: true })),
      unreadNotificationCount: 0,
    }));
  },

  updateNotificationPrefs: async (patch) => {
    const prefs = await notificationsApi.updatePreferences(patch);
    set({ notificationPrefs: prefs });
    return prefs;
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
  if (useMemberStore.getState().currentUsername !== username) {
    useMemberStore.setState({ currentUsername: username });
  }
});
