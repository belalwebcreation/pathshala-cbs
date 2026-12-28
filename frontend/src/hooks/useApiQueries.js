import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  adminApi,
  categoriesApi,
  challengesApi,
  conversationsApi,
  notificationsApi,
  postsApi,
  queryKeys,
  readingListsApi,
  reviewsApi,
  searchApi,
  storageApi,
  usersApi,
} from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { isSocketConnected } from '@/services/socketClient';
import { notificationListParams } from '@/utils/notifications';

/**
 * TanStack Query hooks over src/services/api.js.
 * Stores keep the interactive list state for existing pages; these hooks
 * are the cache-backed read/write path (admin dashboard/analytics,
 * storage, search, notifications badge, post detail, ...) and the
 * socket layer invalidates these keys on realtime events.
 */

export function useFeedQuery(params = {}, options = {}) {
  return useQuery({
    queryKey: queryKeys.feed(params),
    queryFn: () => postsApi.list(params),
    ...options,
  });
}

export function usePostQuery(id, options = {}) {
  return useQuery({
    queryKey: queryKeys.post(id),
    queryFn: () => postsApi.getById(id),
    enabled: Boolean(id),
    ...options,
  });
}

export function usePostCommentsQuery(postId, options = {}) {
  return useQuery({
    queryKey: queryKeys.postComments(postId),
    queryFn: () => postsApi.listComments(postId, { page: 1, limit: 50 }),
    enabled: Boolean(postId),
    ...options,
  });
}

export function useMembersQuery(params = {}, options = {}) {
  return useQuery({
    queryKey: queryKeys.members(params),
    queryFn: () => usersApi.list(params),
    ...options,
  });
}

export function useProfileQuery(idOrUsername, options = {}) {
  return useQuery({
    queryKey: queryKeys.profile(idOrUsername),
    queryFn: () => usersApi.getProfile(idOrUsername),
    enabled: Boolean(idOrUsername),
    ...options,
  });
}

export function useReviewsQuery(params = {}, options = {}) {
  return useQuery({
    queryKey: queryKeys.reviews(params),
    queryFn: () => reviewsApi.list(params),
    ...options,
  });
}

export function useReadingListsQuery(options = {}) {
  const username = useAuthStore((s) => s.user?.username || '');
  return useQuery({
    queryKey: queryKeys.readingLists,
    queryFn: () => readingListsApi.mine(username),
    ...options,
  });
}

export function useCategoriesQuery(options = {}) {
  return useQuery({
    queryKey: queryKeys.categories,
    queryFn: () => categoriesApi.list(),
    staleTime: 5 * 60 * 1000,
    ...options,
  });
}

export function useChallengesQuery(options = {}) {
  return useQuery({
    queryKey: queryKeys.challenges,
    queryFn: () => challengesApi.list(),
    ...options,
  });
}

export function useSearchQuery(q, options = {}) {
  return useQuery({
    queryKey: queryKeys.search(q),
    queryFn: () => searchApi.search(q),
    enabled: Boolean(q && q.trim().length >= 2),
    ...options,
  });
}

export function useConversationsQuery(options = {}) {
  const userId = useAuthStore((s) => s.user?.id || '');
  return useQuery({
    queryKey: queryKeys.conversations,
    queryFn: () => conversationsApi.list({ page: 1, limit: 50 }, userId),
    // Polling fallback when the socket is offline.
    refetchInterval: options.refetchInterval ?? (() => (isSocketConnected() ? false : 30000)),
    ...options,
  });
}

export function useMessagesQuery(conversationId, options = {}) {
  const userId = useAuthStore((s) => s.user?.id || '');
  return useQuery({
    queryKey: queryKeys.messages(conversationId),
    queryFn: () =>
      conversationsApi.listMessages(conversationId, { page: 1, limit: 30 }, userId),
    enabled: Boolean(conversationId),
    refetchInterval: options.refetchInterval ?? (() => (isSocketConnected() ? false : 30000)),
    ...options,
  });
}

export function useNotificationsQuery(options = {}) {
  return useQuery({
    queryKey: queryKeys.notifications,
    queryFn: () => notificationsApi.list(notificationListParams('all')),
    refetchInterval: options.refetchInterval ?? 60000,
    ...options,
  });
}

/**
 * Cursor-paginated notifications for cache-backed consumers; falls
 * back to page numbers when the backend has no cursor yet. The
 * interactive page itself uses the member store (optimistic
 * mutations + socket sync live there).
 */
export function useNotificationsInfiniteQuery(filter = 'all', options = {}) {
  return useInfiniteQuery({
    queryKey: [...queryKeys.notifications, filter],
    initialPageParam: null,
    queryFn: ({ pageParam }) =>
      notificationsApi.list(
        notificationListParams(filter, {
          cursor: pageParam?.cursor || null,
          page: pageParam?.page || null,
        })
      ),
    getNextPageParam: (lastPage) => {
      if (!lastPage.hasMore || lastPage.items.length === 0) return undefined;
      if (lastPage.nextCursor) return { cursor: lastPage.nextCursor };
      return { page: (lastPage.page || 1) + 1 };
    },
    ...options,
  });
}

export function useNotificationPrefsQuery(options = {}) {
  return useQuery({
    queryKey: queryKeys.notificationPrefs,
    queryFn: () => notificationsApi.getPreferences(),
    ...options,
  });
}

export function useStorageStatusQuery(options = {}) {
  return useQuery({
    queryKey: queryKeys.storageStatus,
    queryFn: () => storageApi.googleStatus(),
    ...options,
  });
}

export function useStorageProvidersQuery(options = {}) {
  return useQuery({
    queryKey: queryKeys.storageProviders,
    queryFn: () => storageApi.providers(),
    staleTime: 5 * 60 * 1000,
    ...options,
  });
}

export function useAdminDashboardQuery(options = {}) {
  return useQuery({
    queryKey: queryKeys.adminDashboard,
    queryFn: () => adminApi.dashboard(),
    ...options,
  });
}

export function useAdminAnalyticsQuery(days = 30, options = {}) {
  return useQuery({
    queryKey: queryKeys.adminAnalytics(days),
    queryFn: () => adminApi.analytics(days),
    ...options,
  });
}

/** Generic mutation that invalidates the given query keys on success. */
export function useApiMutation(mutationFn, invalidateKeys = []) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      for (const key of invalidateKeys) {
        queryClient.invalidateQueries({ queryKey: key });
      }
    },
  });
}
