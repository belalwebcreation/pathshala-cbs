import { create } from 'zustand';
import { commentsApi, postsApi, reportsApi } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';

/**
 * Feed state backed by /api/v1/posts + /api/v1/comments (Phase 12).
 * Starts empty; pages call loadFeed()/loadSaved()/loadPost() and render
 * Skeleton / EmptyState / error from isLoading + error. Mutations call
 * the API first (reactions/bookmarks are optimistic with rollback) and
 * throw normalized { status, message } errors for the UI to toast.
 *
 * Per-page slices: each list page owns a slice in `feedSlices`
 * (main / discussions / profile / announcements / explore) with its
 * own posts, params, cursor and loading/error state, so visiting a
 * profile, the discussions page or the announcements sidebar can no
 * longer clobber the main feed (or each other). The top-level
 * posts/isLoading/feedHasMore/... fields mirror the `main` slice for
 * existing readers. A post can exist as a copy in several slices;
 * every mutation/realtime event maps over all copies (plus
 * savedPosts and detailPost) so they never diverge.
 *
 * Pagination is server-side cursor based: loadFeed(params, { slice })
 * replaces that slice with page 1 for the query, loadMoreFeed(slice)
 * appends the next page using the slice's params + nextCursor. A
 * per-slice request id plus AbortController guarantee a slow earlier
 * response (e.g. previous tab) can never overwrite a newer one.
 * `loadedQueryKey` records which query a slice's posts belong to, so
 * pages can show skeletons on a tab/category switch instead of the
 * previous query's posts.
 */
export const FEED_PAGE_SIZE = 10;
export const COMMENTS_PAGE_SIZE = 20;
export const POST_CONTENT_MAX = 5000;

const REACTION_KEYS = ['like', 'love', 'care', 'haha', 'wow', 'sad', 'insightful'];
export const FEED_SLICE_NAMES = ['main', 'discussions', 'profile', 'announcements', 'explore', 'communityGroup'];

function emptySlice() {
  return {
    posts: [],
    isLoading: false,
    isLoadingMore: false,
    loadMoreError: null,
    error: null,
    hasLoaded: false,
    params: {},
    queryKey: null,
    loadedQueryKey: null,
    nextCursor: null,
    hasMore: false,
  };
}

function emptySlices() {
  return Object.fromEntries(FEED_SLICE_NAMES.map((name) => [name, emptySlice()]));
}

const sliceRequestSeq = new Map();
const sliceAbortControllers = new Map();
const commentsRequestSeq = new Map();
// Comments this client deleted, keyed by id:
// { applied, serverCount, echoSeen, httpDone }. The socket echo and
// the HTTP response race each other; whichever lands first applies
// the server deletedCount to commentCount, the other only tops up
// any difference — never a double decrement, never an undercount
// from replies that were not loaded locally.
const locallyDeletedCommentIds = new Map();

function isAbortError(error) {
  return error?.code === 'ERR_CANCELED' || error?.name === 'CanceledError' || error?.name === 'AbortError';
}

function queryKeyOf(params) {
  return JSON.stringify(params || {});
}

/** Partial state replacing one slice, mirroring `main` to top level. */
function withSlice(state, sliceName, patch) {
  const slice = { ...(state.feedSlices[sliceName] || emptySlice()), ...patch };
  const partial = { feedSlices: { ...state.feedSlices, [sliceName]: slice } };
  if (sliceName === 'main') {
    partial.posts = slice.posts;
    partial.isLoading = slice.isLoading;
    partial.isLoadingMore = slice.isLoadingMore;
    partial.loadMoreError = slice.loadMoreError;
    partial.error = slice.error;
    partial.hasLoaded = slice.hasLoaded;
    partial.feedParams = slice.params;
    partial.feedNextCursor = slice.nextCursor;
    partial.feedHasMore = slice.hasMore;
  }
  return partial;
}

/** Every known copy of a post: all slices + saved + detail. */
function findPostCopy(state, postId) {
  for (const slice of Object.values(state.feedSlices)) {
    const found = slice.posts.find((p) => p.id === postId);
    if (found) return found;
  }
  if (state.detailPost?.id === postId) return state.detailPost;
  return state.savedPosts.find((p) => p.id === postId) || null;
}

export function selectPostById(state, postId) {
  return findPostCopy(state, postId);
}

/**
 * Apply `fn` to every copy of a post (all slices, savedPosts,
 * detailPost). `fn` must be pure: it runs once per copy.
 */
function mapPostEverywhere(state, postId, fn) {
  let partial = {};
  let feedSlices = state.feedSlices;
  for (const [name, slice] of Object.entries(state.feedSlices)) {
    if (!slice.posts.some((p) => p.id === postId)) continue;
    const posts = slice.posts.map((p) => (p.id === postId ? fn(p) : p));
    feedSlices = { ...feedSlices, [name]: { ...slice, posts } };
    if (name === 'main') partial.posts = posts;
  }
  if (feedSlices !== state.feedSlices) partial.feedSlices = feedSlices;
  if (state.savedPosts.some((p) => p.id === postId)) {
    partial.savedPosts = state.savedPosts.map((p) => (p.id === postId ? fn(p) : p));
  }
  if (state.detailPost?.id === postId) {
    partial.detailPost = fn(state.detailPost);
  }
  return partial;
}

/** Remove every copy of a post (slices, saved, detail, bookmarks). */
function removePostEverywhere(state, postId) {
  let partial = {};
  let feedSlices = state.feedSlices;
  for (const [name, slice] of Object.entries(state.feedSlices)) {
    if (!slice.posts.some((p) => p.id === postId)) continue;
    const posts = slice.posts.filter((p) => p.id !== postId);
    feedSlices = { ...feedSlices, [name]: { ...slice, posts } };
    if (name === 'main') partial.posts = posts;
  }
  if (feedSlices !== state.feedSlices) partial.feedSlices = feedSlices;
  partial.savedPosts = state.savedPosts.filter((p) => p.id !== postId);
  partial.bookmarkedIds = state.bookmarkedIds.filter((id) => id !== postId);
  if (state.detailPost?.id === postId) partial.detailPost = null;
  return partial;
}

/** Fold viewer-relative myReaction/isBookmarked from a page into state. */
function viewerStateFor(state, items) {
  const userReactions = { ...state.userReactions };
  const bookmarked = new Set(state.bookmarkedIds);
  items.forEach((post) => {
    if (post.myReaction) userReactions[post.id] = post.myReaction;
    else delete userReactions[post.id];
    if (post.isBookmarked) bookmarked.add(post.id);
    else bookmarked.delete(post.id);
  });
  return { userReactions, bookmarkedIds: [...bookmarked] };
}

/** Keep already-loaded comment threads when a post row is refreshed. */
function withPreservedComments(state, items) {
  return items.map((post) => {
    const known = findPostCopy(state, post.id);
    return {
      ...post,
      comments: known?.comments?.length ? known.comments : post.comments,
    };
  });
}

function authorFromUser(user) {
  return {
    id: user.id,
    fullName: user.fullName,
    username: user.username,
    avatarUrl: user.avatarUrl || '',
    role: user.role,
  };
}

/**
 * Author carried by a realtime comment payload. The backend emits
 * both `author` and a populated `authorId` object
 * ({ _id, fullName, username, avatarUrl }); older payloads may carry
 * a bare authorId string plus authorUsername. Returns
 * { authorId, author|null } where author is null when the payload
 * has no display fields at all.
 */
function realtimeAuthor(raw) {
  const obj =
    raw?.author && typeof raw.author === 'object'
      ? raw.author
      : raw?.authorId && typeof raw.authorId === 'object'
        ? raw.authorId
        : null;
  const authorId = String(obj?.id || obj?._id || raw?.authorId || raw?.author || '');
  const fullName = obj?.fullName || '';
  const username = obj?.username || raw?.authorUsername || '';
  const avatarUrl = obj?.avatarUrl || '';
  return {
    authorId,
    author:
      fullName || username || avatarUrl
        ? { id: authorId, fullName, username, avatarUrl }
        : null,
  };
}

/** Fill blank author display fields from a fuller author object. */
function fillAuthor(current, incoming) {
  if (!incoming) return current;
  if (!current) return incoming;
  return {
    ...current,
    id: current.id || incoming.id,
    fullName: current.fullName || incoming.fullName || '',
    username: current.username || incoming.username || '',
    avatarUrl: current.avatarUrl || incoming.avatarUrl || '',
  };
}

/** Drop comments/replies whose id is in `ids` from a thread. */
function withoutComments(comments, ids) {
  return (comments || [])
    .filter((c) => !ids.has(c.id))
    .map((c) =>
      (c.replies || []).some((r) => ids.has(r.id))
        ? { ...c, replies: c.replies.filter((r) => !ids.has(r.id)) }
        : c
    );
}

/**
 * Merge a PATCH response over a local copy. Fields the response omits
 * (undefined) keep their local value, while an explicit empty media
 * list or null bookMeta means the editor cleared them and must win.
 */
function mergePatchedPost(local, patched) {
  // Editing never unpins: a PATCH response that omits the pin fields
  // (normalized to false) must not drop a pinned group post's pin.
  // Pin state only changes through the pin endpoints.
  const pinned = Boolean(
    local.isPinned || local.pinnedInGroup || patched.isPinned || patched.pinnedInGroup
  );
  return {
    ...local,
    ...patched,
    isPinned: pinned,
    pinnedInGroup: pinned,
    author: local.author?.fullName ? local.author : patched.author,
    comments: local.comments,
    media: patched.media !== undefined ? patched.media : local.media,
    bookMeta: patched.bookMeta !== undefined ? patched.bookMeta : local.bookMeta,
    reactions: local.reactions,
    commentCount: local.commentCount,
    shareCount: local.shareCount,
  };
}

export const useFeedStore = create((set, get) => ({
  currentUser: useAuthStore.getState().user,
  // Top-level fields mirror the `main` slice (see withSlice).
  posts: [],
  isLoading: false,
  isLoadingMore: false,
  loadMoreError: null,
  error: null,
  hasLoaded: false,
  feedParams: {},
  feedNextCursor: null,
  feedHasMore: false,
  feedSlices: emptySlices(),
  detailPost: null,
  drafts: [],
  draftsLoaded: false,
  isLoadingDrafts: false,
  userReactions: {}, // hydrated from API myReaction per viewer
  bookmarkedIds: [],
  savedPosts: [],
  savedLoaded: false,
  commentsMeta: {}, // postId -> { nextCursor, hasMore, isLoadingMore }
  reactorsByPost: {}, // postId -> { items, isLoading, error }

  setCurrentUser: (user) => set({ currentUser: user }),

  /**
   * Username/name/avatar change: rewrite the author on every cached
   * copy (all slices, saved, drafts, detail, comment threads) so no
   * stale @old-username links survive an Edit Profile save.
   */
  syncAuthorProfile: (user) => {
    if (!user?.id) return;
    const patchAuthor = (author) =>
      author && String(author.id) === String(user.id)
        ? {
            ...author,
            fullName: user.fullName || author.fullName,
            username: user.username || author.username,
            avatarUrl: user.avatarUrl ?? author.avatarUrl,
          }
        : author;
    const patchComments = (comments) =>
      (comments || []).map((c) => ({
        ...c,
        author: patchAuthor(c.author),
        replies: patchComments(c.replies),
      }));
    const patchPost = (post) =>
      post
        ? { ...post, author: patchAuthor(post.author), comments: patchComments(post.comments) }
        : post;
    set((state) => {
      const feedSlices = Object.fromEntries(
        Object.entries(state.feedSlices).map(([name, slice]) => [
          name,
          { ...slice, posts: slice.posts.map(patchPost) },
        ])
      );
      return {
        feedSlices,
        posts: feedSlices.main.posts,
        savedPosts: state.savedPosts.map(patchPost),
        drafts: state.drafts.map(patchPost),
        detailPost: patchPost(state.detailPost),
        currentUser:
          state.currentUser && String(state.currentUser.id) === String(user.id)
            ? { ...state.currentUser, ...user }
            : state.currentUser,
      };
    });
  },

  loadFeed: async (params = {}, { append = false, slice: sliceName = 'main' } = {}) => {
    const state = get();
    const slice = state.feedSlices[sliceName] || emptySlice();
    if (append && (slice.isLoadingMore || slice.isLoading || !slice.hasMore)) return [];
    const requestId = (sliceRequestSeq.get(sliceName) || 0) + 1;
    sliceRequestSeq.set(sliceName, requestId);
    sliceAbortControllers.get(sliceName)?.abort();
    const controller = new AbortController();
    sliceAbortControllers.set(sliceName, controller);

    const { cursor: _ignored, ...baseParams } = append ? slice.params : params;
    const requestParams = {
      limit: FEED_PAGE_SIZE,
      ...baseParams,
      ...(append && slice.nextCursor ? { cursor: slice.nextCursor } : {}),
    };

    if (append) {
      set((current) => withSlice(current, sliceName, { isLoadingMore: true, loadMoreError: null }));
    } else {
      set((current) =>
        withSlice(current, sliceName, {
          isLoading: true,
          error: null,
          loadMoreError: null,
          queryKey: queryKeyOf(params),
        })
      );
    }

    try {
      const { items, nextCursor, hasMore } = await postsApi.list(requestParams, {
        signal: controller.signal,
      });
      if (requestId !== sliceRequestSeq.get(sliceName)) return []; // superseded
      set((current) => {
        const currentSlice = current.feedSlices[sliceName] || emptySlice();
        const page = withPreservedComments(current, items);
        let posts;
        if (append) {
          const seen = new Set(currentSlice.posts.map((p) => p.id));
          posts = [...currentSlice.posts, ...page.filter((p) => !seen.has(p.id))];
        } else {
          // Replace (not merge) so switching tabs/categories never
          // shows stale posts from the previous query.
          posts = page;
        }
        return {
          ...withSlice(current, sliceName, {
            posts,
            isLoading: false,
            isLoadingMore: false,
            hasLoaded: true,
            params: append ? currentSlice.params : { ...params },
            loadedQueryKey: append ? currentSlice.loadedQueryKey : queryKeyOf(params),
            nextCursor,
            hasMore,
          }),
          ...viewerStateFor(current, items),
        };
      });
      return items;
    } catch (error) {
      if (requestId !== sliceRequestSeq.get(sliceName) || isAbortError(error)) return [];
      if (append) {
        set((current) => withSlice(current, sliceName, { isLoadingMore: false, loadMoreError: error }));
      } else {
        set((current) => withSlice(current, sliceName, { isLoading: false, error }));
      }
      throw error;
    }
  },

  loadMoreFeed: async (sliceName = 'main') => get().loadFeed({}, { append: true, slice: sliceName }),

  /**
   * Posts fetched outside the feed query (e.g. a community group's
   * post list) live in their own slice so PostCard mutations —
   * reactions, comments, edit, delete, share, bookmark — map over
   * them exactly like feed copies. The owning page clears the slice
   * on unmount so group posts never linger into another surface.
   */
  setExternalPosts: (sliceName, posts, { append = false } = {}) => {
    set((state) => {
      const slice = state.feedSlices[sliceName] || emptySlice();
      const page = withPreservedComments(state, posts || []);
      let next;
      if (append) {
        const seen = new Set(slice.posts.map((p) => p.id));
        next = [...slice.posts, ...page.filter((p) => !seen.has(p.id))];
      } else {
        next = page;
      }
      return {
        ...withSlice(state, sliceName, { posts: next, hasLoaded: true }),
        ...viewerStateFor(state, posts || []),
      };
    });
  },

  prependExternalPost: (sliceName, post) => {
    if (!post?.id) return;
    set((state) => {
      const slice = state.feedSlices[sliceName] || emptySlice();
      return {
        ...withSlice(state, sliceName, {
          posts: [post, ...slice.posts.filter((p) => p.id !== post.id)],
          hasLoaded: true,
        }),
        ...viewerStateFor(state, [post]),
      };
    });
  },

  clearExternalPosts: (sliceName) => {
    set((state) =>
      withSlice(state, sliceName, { posts: [], hasLoaded: false, hasMore: false, nextCursor: null })
    );
  },

  /** Patch every cached copy of a post (pin/status changes from outside the feed). */
  patchPostEverywhere: (postId, patch) => {
    set((state) =>
      mapPostEverywhere(state, postId, (p) => ({
        ...p,
        ...(typeof patch === 'function' ? patch(p) : patch),
      }))
    );
  },

  removePostLocally: (postId) => {
    set((state) => removePostEverywhere(state, postId));
  },

  /** Saved list is fetched once (or on demand), never per feed-tab change. */
  loadSaved: async ({ force = false } = {}) => {
    if (get().savedLoaded && !force) return get().savedPosts;
    const { items } = await postsApi.list({ feed: 'saved', limit: 50 });
    // Kept separate from every feed slice so saved items never leak
    // into a following/category feed list.
    set({ savedPosts: items, bookmarkedIds: items.map((p) => p.id), savedLoaded: true });
    return items;
  },

  loadDrafts: async () => {
    set({ isLoadingDrafts: true });
    try {
      const { items } = await postsApi.listDrafts();
      const me = get().currentUser;
      const drafts = items.map((draft) =>
        me && !draft.author?.fullName ? { ...draft, author: authorFromUser(me) } : draft
      );
      set({ drafts, draftsLoaded: true, isLoadingDrafts: false });
      return drafts;
    } catch (error) {
      set({ isLoadingDrafts: false });
      throw error;
    }
  },

  loadPost: async (postId) => {
    let post;
    try {
      post = await postsApi.getById(postId);
    } catch (error) {
      // Gone/invisible server-side: drop stale local copies so the
      // detail page shows "not found" instead of the cached post.
      if (error?.status === 404) {
        set((state) => removePostEverywhere(state, postId));
      }
      throw error;
    }
    set((state) => {
      const known = findPostCopy(state, post.id);
      const detailPost = {
        ...post,
        comments: known?.comments?.length ? known.comments : post.comments,
      };
      return {
        ...viewerStateFor(state, [post]),
        // Refresh existing copies in place; never prepend the detail
        // post into a feed slice it may not belong to.
        ...mapPostEverywhere(state, post.id, (p) => ({
          ...detailPost,
          comments: p.comments?.length ? p.comments : detailPost.comments,
        })),
        detailPost,
      };
    });
    return post;
  },

  loadComments: async (postId, { append = false } = {}) => {
    const meta = get().commentsMeta[postId];
    if (append && (meta?.isLoadingMore || !meta?.hasMore)) return [];
    const requestId = (commentsRequestSeq.get(postId) || 0) + 1;
    commentsRequestSeq.set(postId, requestId);
    if (append) {
      set((state) => ({
        commentsMeta: {
          ...state.commentsMeta,
          [postId]: { ...state.commentsMeta[postId], isLoadingMore: true },
        },
      }));
    }
    try {
      const { items, nextCursor, hasMore } = await postsApi.listComments(postId, {
        limit: COMMENTS_PAGE_SIZE,
        ...(append && meta?.nextCursor ? { cursor: meta.nextCursor } : {}),
      });
      if (commentsRequestSeq.get(postId) !== requestId) return [];
      set((state) => ({
        commentsMeta: {
          ...state.commentsMeta,
          [postId]: { nextCursor, hasMore, isLoadingMore: false },
        },
        ...mapPostEverywhere(state, postId, (p) => {
          if (!append) return { ...p, comments: items };
          const seen = new Set((p.comments || []).map((c) => c.id));
          return { ...p, comments: [...(p.comments || []), ...items.filter((c) => !seen.has(c.id))] };
        }),
      }));
      return items;
    } catch (error) {
      if (append) {
        set((state) => ({
          commentsMeta: {
            ...state.commentsMeta,
            [postId]: { ...state.commentsMeta[postId], isLoadingMore: false },
          },
        }));
      }
      throw error;
    }
  },

  loadMoreComments: async (postId) => get().loadComments(postId, { append: true }),

  loadReactors: async (postId) => {
    set((state) => ({
      reactorsByPost: {
        ...state.reactorsByPost,
        [postId]: { items: state.reactorsByPost[postId]?.items || [], isLoading: true, error: null },
      },
    }));
    try {
      const { items } = await postsApi.listReactions(postId, { limit: 50 });
      set((state) => ({
        reactorsByPost: { ...state.reactorsByPost, [postId]: { items, isLoading: false, error: null } },
      }));
      return items;
    } catch (error) {
      set((state) => ({
        reactorsByPost: {
          ...state.reactorsByPost,
          [postId]: { items: state.reactorsByPost[postId]?.items || [], isLoading: false, error },
        },
      }));
      throw error;
    }
  },

  /** POST /posts/:id/share; adopts the server count when it returns one. */
  sharePost: async (postId) => {
    const { shareCount } = await postsApi.share(postId);
    set((state) =>
      mapPostEverywhere(state, postId, (p) => ({
        ...p,
        shareCount: shareCount != null ? shareCount : (p.shareCount || 0) + 1,
      }))
    );
    return shareCount;
  },

  createPost: async ({ content, postType, category, visibility, bookMeta, media }) => {
    const post = await postsApi.create({
      content,
      postType: postType || 'general',
      category,
      visibility: visibility || 'public',
      status: 'published',
      ...(bookMeta?.title ? { bookMeta } : {}),
      ...(media?.length ? { media } : {}),
    });
    // Create response authorId is unpopulated; attach the signed-in user.
    const me = get().currentUser;
    const withAuthor = me ? { ...post, author: authorFromUser(me) } : post;
    set((state) => {
      const main = state.feedSlices.main;
      let partial = withSlice(state, 'main', {
        posts: [withAuthor, ...main.posts.filter((p) => p.id !== withAuthor.id)],
      });
      if (withAuthor.postType === 'announcement') {
        const announcements = state.feedSlices.announcements;
        partial = {
          ...partial,
          ...withSlice({ ...state, feedSlices: partial.feedSlices }, 'announcements', {
            posts: [withAuthor, ...announcements.posts.filter((p) => p.id !== withAuthor.id)],
          }),
        };
      }
      return partial;
    });
    return withAuthor;
  },

  /**
   * Save a draft. Editing an existing draft PATCHes that same post
   * (status stays 'draft') instead of POSTing a duplicate; a brand
   * new draft POSTs. Note the backend PATCH currently accepts
   * content/category/visibility/status only — media/postType/bookMeta
   * are sent (sanitized) so they apply if the API grows them, and are
   * stripped server-side until then.
   */
  saveDraft: async ({ draftId, content, postType, category, visibility, bookMeta, media }) => {
    if (draftId) {
      const patched = await postsApi.update(draftId, {
        content,
        category,
        visibility: visibility || 'public',
        status: 'draft',
        postType: postType || 'general',
        ...(bookMeta?.title ? { bookMeta } : {}),
        ...(media !== undefined ? { media } : {}),
      });
      let updated = patched;
      set((state) => ({
        drafts: state.drafts.map((d) => {
          if (d.id !== draftId) return d;
          updated = {
            ...mergePatchedPost(d, patched),
            // The composer is the source of truth for these until the
            // backend PATCH persists them.
            postType: postType || d.postType,
            bookMeta: bookMeta?.title ? bookMeta : d.bookMeta,
            media: media !== undefined ? media : d.media,
          };
          return updated;
        }),
        draftsLoaded: true,
      }));
      return updated;
    }
    const draft = await postsApi.create({
      content,
      postType: postType || 'general',
      category,
      visibility: visibility || 'public',
      status: 'draft',
      ...(bookMeta?.title ? { bookMeta } : {}),
      ...(media?.length ? { media } : {}),
    });
    const me = get().currentUser;
    const withAuthor = me && !draft.author?.fullName ? { ...draft, author: authorFromUser(me) } : draft;
    set((state) => ({
      drafts: [withAuthor, ...state.drafts.filter((d) => d.id !== withAuthor.id)],
      draftsLoaded: true,
    }));
    return withAuthor;
  },

  deleteDraft: async (draftId) => {
    await postsApi.remove(draftId);
    set((state) => ({ drafts: state.drafts.filter((d) => d.id !== draftId) }));
  },

  /**
   * Publish a draft in place via PATCH status:'published'. Optional
   * updates carry the composer's current edits when publishing from
   * the editor; without them the stored draft is published as-is.
   */
  publishDraft: async (draftId, updates = {}) => {
    const { content, postType, category, visibility, bookMeta, media } = updates;
    const patched = await postsApi.update(draftId, {
      ...(content !== undefined ? { content } : {}),
      ...(category !== undefined ? { category } : {}),
      ...(visibility !== undefined ? { visibility } : {}),
      ...(postType !== undefined ? { postType } : {}),
      ...(bookMeta?.title ? { bookMeta } : {}),
      ...(media !== undefined ? { media } : {}),
      status: 'published',
    });
    const me = get().currentUser;
    let published = me ? { ...patched, author: authorFromUser(me) } : patched;
    set((state) => {
      const localDraft = state.drafts.find((d) => d.id === draftId);
      if (localDraft) {
        published = {
          ...mergePatchedPost(localDraft, patched),
          author: me ? authorFromUser(me) : localDraft.author,
          status: 'published',
          postType: postType || localDraft.postType,
          bookMeta: bookMeta?.title ? bookMeta : localDraft.bookMeta,
          media: media !== undefined ? media : localDraft.media,
        };
      }
      const main = state.feedSlices.main;
      return {
        drafts: state.drafts.filter((d) => d.id !== draftId),
        ...withSlice(state, 'main', {
          posts: [published, ...main.posts.filter((p) => p.id !== draftId)],
        }),
      };
    });
    return published;
  },

  updatePost: async (postId, updates) => {
    const { content, category, visibility, status, postType, bookMeta, media } = updates;
    const patched = await postsApi.update(postId, {
      content,
      category,
      visibility,
      status,
      postType,
      ...(bookMeta?.title ? { bookMeta } : {}),
      ...(media !== undefined ? { media } : {}),
    });
    set((state) => ({
      ...mapPostEverywhere(state, postId, (p) => mergePatchedPost(p, patched)),
      drafts: state.drafts.map((d) => (d.id === postId ? mergePatchedPost(d, patched) : d)),
    }));
    return patched;
  },

  deletePost: async (postId) => {
    await postsApi.remove(postId);
    set((state) => ({
      ...removePostEverywhere(state, postId),
      drafts: state.drafts.filter((d) => d.id !== postId),
    }));
  },

  togglePinPost: async (postId) => {
    const { isPinned } = await postsApi.togglePin(postId);
    set((state) =>
      mapPostEverywhere(state, postId, (p) => ({
        ...p,
        isPinned,
        pinnedInGroup: isPinned,
      }))
    );
    return isPinned;
  },

  toggleBookmark: async (postId) => {
    const wasBookmarked = get().bookmarkedIds.includes(postId);
    set((state) => ({
      bookmarkedIds: wasBookmarked
        ? state.bookmarkedIds.filter((id) => id !== postId)
        : [postId, ...state.bookmarkedIds],
    }));
    try {
      const { bookmarked } = await postsApi.toggleBookmark(postId);
      set((state) => {
        // Keep the cached saved list in sync so it never needs a
        // refetch just because a bookmark toggled in the feed.
        const known = findPostCopy(state, postId);
        return {
          bookmarkedIds: bookmarked
            ? [...new Set([postId, ...state.bookmarkedIds])]
            : state.bookmarkedIds.filter((id) => id !== postId),
          savedPosts: bookmarked
            ? known && !state.savedPosts.some((p) => p.id === postId)
              ? [known, ...state.savedPosts]
              : state.savedPosts
            : state.savedPosts.filter((p) => p.id !== postId),
        };
      });
      return bookmarked;
    } catch (error) {
      set((state) => ({
        bookmarkedIds: wasBookmarked
          ? [...new Set([postId, ...state.bookmarkedIds])]
          : state.bookmarkedIds.filter((id) => id !== postId),
      }));
      throw error;
    }
  },

  setReaction: async (postId, reactionKey) => {
    const prev = get().userReactions[postId] || null;
    const applyLocal = (next) =>
      set((state) => {
        const userReactions = { ...state.userReactions };
        if (next) userReactions[postId] = next;
        else delete userReactions[postId];
        return {
          userReactions,
          ...mapPostEverywhere(state, postId, (post) => {
            const reactions = { ...post.reactions };
            if (prev && reactions[prev] > 0) reactions[prev] -= 1;
            if (next) reactions[next] = (reactions[next] || 0) + 1;
            return { ...post, reactions };
          }),
        };
      });
    applyLocal(prev === reactionKey ? null : reactionKey);
    try {
      const { reaction } = await postsApi.toggleReaction(postId, reactionKey);
      // Reconcile with server truth if it differs from the optimistic guess.
      if ((get().userReactions[postId] || null) !== reaction) {
        set((state) => {
          const userReactions = { ...state.userReactions };
          if (reaction) userReactions[postId] = reaction;
          else delete userReactions[postId];
          return { userReactions };
        });
      }
      return reaction;
    } catch (error) {
      applyLocal(prev);
      throw error;
    }
  },

  addComment: async (postId, content) => {
    const comment = await postsApi.createComment(postId, content);
    const me = get().currentUser;
    const withAuthor = me
      ? {
          ...comment,
          author: { id: me.id, fullName: me.fullName, username: me.username, avatarUrl: me.avatarUrl || '' },
        }
      : comment;
    set((state) =>
      mapPostEverywhere(state, postId, (p) => {
        // The realtime echo may have landed first; never duplicate.
        if ((p.comments || []).some((c) => c.id === withAuthor.id)) return p;
        if (withAuthor.parentCommentId) {
          return {
            ...p,
            commentCount: (p.commentCount || 0) + 1,
            comments: (p.comments || []).map((c) =>
              c.id === withAuthor.parentCommentId
                ? { ...c, replies: [...(c.replies || []).filter((r) => r.id !== withAuthor.id), withAuthor] }
                : c
            ),
          };
        }
        return {
          ...p,
          comments: [...(p.comments || []), withAuthor],
          commentCount: (p.commentCount || 0) + 1,
        };
      })
    );
    return withAuthor;
  },

  addReply: async (postId, parentCommentId, content) => {
    const reply = await commentsApi.createReply(parentCommentId, content);
    const me = get().currentUser;
    const withAuthor = me
      ? {
          ...reply,
          author: { id: me.id, fullName: me.fullName, username: me.username, avatarUrl: me.avatarUrl || '' },
        }
      : reply;
    set((state) =>
      mapPostEverywhere(state, postId, (p) => {
        const alreadyThere = (p.comments || []).some((c) =>
          (c.replies || []).some((r) => r.id === withAuthor.id)
        );
        if (alreadyThere) return p;
        return {
          ...p,
          commentCount: (p.commentCount || 0) + 1,
          comments: (p.comments || []).map((c) =>
            c.id === parentCommentId
              ? { ...c, replies: [...(c.replies || []), withAuthor] }
              : c
          ),
        };
      })
    );
    return withAuthor;
  },

  editComment: async (postId, commentId, newContent, parentCommentId = null) => {
    const updated = await commentsApi.update(commentId, newContent);
    const content = updated?.content ?? newContent;
    const editedAt = updated?.editedAt || new Date().toISOString();
    set((state) =>
      mapPostEverywhere(state, postId, (p) => ({
        ...p,
        comments: (p.comments || []).map((c) => {
          if (!parentCommentId && c.id === commentId) return { ...c, content, editedAt };
          if (parentCommentId && c.id === parentCommentId) {
            return {
              ...c,
              replies: (c.replies || []).map((r) =>
                r.id === commentId ? { ...r, content, editedAt } : r
              ),
            };
          }
          return c;
        }),
      }))
    );
  },

  deleteComment: async (postId, commentId, parentCommentId = null) => {
    locallyDeletedCommentIds.set(commentId, {
      applied: 0,
      serverCount: null,
      echoSeen: false,
      httpDone: false,
    });
    let result;
    try {
      result = await commentsApi.remove(commentId);
    } catch (error) {
      locallyDeletedCommentIds.delete(commentId);
      throw error;
    }
    set((state) => {
      // Server deletedCount (comment + cascaded replies) is the
      // truth; the locally loaded reply count is only a fallback
      // for responses/echoes that do not carry it. The socket echo
      // may already have applied some/all of it (see
      // applyPostCommentDeleted) — apply only the remainder.
      const entry = locallyDeletedCommentIds.get(commentId);
      const known = findPostCopy(state, postId);
      const removed = (known?.comments || []).find((c) => c.id === commentId);
      const fallback = parentCommentId ? 1 : 1 + (removed?.replies?.length || 0);
      const total = entry?.serverCount ?? result?.deletedCount ?? fallback;
      const decrement = Math.max(0, total - (entry?.applied || 0));
      if (entry) {
        entry.applied = (entry.applied || 0) + decrement;
        entry.serverCount = total;
        entry.httpDone = true;
        if (entry.echoSeen) locallyDeletedCommentIds.delete(commentId);
      }
      const ids = new Set([
        commentId,
        ...(result?.deletedCommentIds || []).map(String),
        ...(result?.deletedReplyIds || []).map(String),
      ]);
      return mapPostEverywhere(state, postId, (p) => ({
        ...p,
        commentCount: Math.max(0, (p.commentCount || 0) - decrement),
        comments: withoutComments(p.comments, ids),
      }));
    });
  },

  toggleCommentLike: async (postId, commentId, parentCommentId = null) => {
    const { reacted } = await commentsApi.toggleReaction(commentId, 'like');
    const adjust = (c) => ({
      ...c,
      likedByMe: reacted,
      likeCount: Math.max(0, (c.likeCount || 0) + (reacted ? 1 : -1)),
    });
    set((state) =>
      mapPostEverywhere(state, postId, (p) => ({
        ...p,
        comments: (p.comments || []).map((c) => {
          if (!parentCommentId && c.id === commentId) return adjust(c);
          if (parentCommentId && c.id === parentCommentId) {
            return {
              ...c,
              replies: (c.replies || []).map((r) => (r.id === commentId ? adjust(r) : r)),
            };
          }
          return c;
        }),
      }))
    );
    return reacted;
  },

  reportContent: async ({ targetType, targetId, reason = 'other', details = '' }) =>
    reportsApi.create({ targetType, targetId, reason, details }),

  /* ---------- Realtime post-room events (post:*) ---------- */
  // Payloads are the backend's emitToPost shapes. Counts arrive as
  // absolute server values, so our own echo (the room includes the
  // actor's socket) reconciles instead of double-counting.

  applyPostReaction: (payload = {}) => {
    const postId = payload.postId ? String(payload.postId) : '';
    if (!postId) return;
    const counts = payload.reactionCounts || payload.reactions;
    set((state) => {
      const partial = counts
        ? mapPostEverywhere(state, postId, (p) => ({
            ...p,
            reactions: Object.fromEntries(REACTION_KEYS.map((k) => [k, counts[k] || 0])),
            totalReactions:
              payload.totalReactions ??
              REACTION_KEYS.reduce((sum, k) => sum + (counts[k] || 0), 0),
          }))
        : {};
      const me = state.currentUser;
      if (me && payload.actorId && String(payload.actorId) === String(me.id)) {
        const userReactions = { ...state.userReactions };
        if (payload.reaction) userReactions[postId] = payload.reaction;
        else delete userReactions[postId];
        partial.userReactions = userReactions;
      }
      return partial;
    });
  },

  applyPostShare: (payload = {}) => {
    const postId = payload.postId ? String(payload.postId) : '';
    if (!postId) return;
    set((state) => {
      const isMine =
        state.currentUser &&
        payload.actorId &&
        String(payload.actorId) === String(state.currentUser.id);
      return mapPostEverywhere(state, postId, (p) => ({
        ...p,
        shareCount:
          payload.shareCount != null
            ? payload.shareCount
            : isMine
              ? p.shareCount || 0 // own echo; sharePost() already counted it
              : (p.shareCount || 0) + 1,
      }));
    });
  },

  applyPostComment: (payload = {}) => {
    const postId = payload.postId ? String(payload.postId) : '';
    const raw = payload.comment;
    if (!postId || !raw) return;
    const commentId = String(raw.id || raw._id || '');
    if (!commentId) return;
    const parentCommentId = raw.parentCommentId ? String(raw.parentCommentId) : null;
    // Author display fields arrive on raw.author and/or the
    // populated raw.authorId object ({ fullName, username,
    // avatarUrl }) — read both, not just authorUsername.
    const { authorId, author: payloadAuthor } = realtimeAuthor(raw);
    set((state) => {
      const me = state.currentUser;
      // Only append into threads that were actually loaded; other
      // copies just take the count bump so opening comments later
      // does not show a lone realtime comment as the whole thread.
      const threadLoaded = Boolean(state.commentsMeta[postId]);
      return mapPostEverywhere(state, postId, (p) => {
        const comments = p.comments || [];
        const exists =
          comments.some((c) => c.id === commentId) ||
          comments.some((c) => (c.replies || []).some((r) => r.id === commentId));
        if (exists) {
          // Own echo / already applied: no duplicate, no recount —
          // but fill any blank author fields from the payload.
          if (!payloadAuthor) return p;
          const fill = (c) =>
            c.id === commentId ? { ...c, author: fillAuthor(c.author, payloadAuthor) } : c;
          return {
            ...p,
            comments: comments.map((c) => ({
              ...fill(c),
              replies: (c.replies || []).map(fill),
            })),
          };
        }
        const knownAuthor =
          comments.find((c) => c.author?.id === authorId)?.author ||
          comments.flatMap((c) => c.replies || []).find((r) => r.author?.id === authorId)?.author;
        const author =
          me && authorId === String(me.id)
            ? { id: me.id, fullName: me.fullName, username: me.username, avatarUrl: me.avatarUrl || '' }
            : fillAuthor(payloadAuthor, knownAuthor) || {
                id: authorId,
                fullName: '',
                username: '',
                avatarUrl: '',
              };
        const comment = {
          id: commentId,
          postId,
          parentCommentId,
          author,
          content: raw.content || '',
          createdAt: raw.createdAt,
          editedAt: raw.editedAt || null,
          likeCount: raw.reactionCount || raw.likeCount || 0,
          likedByMe: false,
          replies: [],
          deletedAt: null,
        };
        const commentCount =
          payload.commentCount != null ? payload.commentCount : (p.commentCount || 0) + 1;
        if (!threadLoaded) return { ...p, commentCount };
        if (parentCommentId) {
          if (!comments.some((c) => c.id === parentCommentId)) return { ...p, commentCount };
          return {
            ...p,
            commentCount,
            comments: comments.map((c) =>
              c.id === parentCommentId
                ? { ...c, replies: [...(c.replies || []), comment] }
                : c
            ),
          };
        }
        return { ...p, commentCount, comments: [...comments, comment] };
      });
    });
  },

  applyPostCommentDeleted: (payload = {}) => {
    const postId = payload.postId ? String(payload.postId) : '';
    const commentId = payload.commentId ? String(payload.commentId) : '';
    if (!postId || !commentId) return;
    const parentCommentId = payload.parentCommentId ? String(payload.parentCommentId) : null;
    // Backend cascades: deletedCount covers the comment plus every
    // descendant reply, including ones never loaded locally — use
    // it instead of guessing from the loaded thread.
    const serverCount =
      Number.isFinite(Number(payload.deletedCount)) && Number(payload.deletedCount) > 0
        ? Number(payload.deletedCount)
        : null;
    const ids = new Set([
      commentId,
      ...(payload.deletedCommentIds || []).map(String),
      ...(payload.deletedReplyIds || []).map(String),
    ]);
    set((state) => {
      const known = findPostCopy(state, postId);
      const removed = (known?.comments || []).find((c) => c.id === commentId);
      const fallback = parentCommentId ? 1 : 1 + (removed?.replies?.length || 0);
      const total = serverCount ?? fallback;
      // Own echo: deleteComment() and this event race; apply only
      // the part of deletedCount not already applied locally.
      const entry = locallyDeletedCommentIds.get(commentId);
      let decrement = total;
      if (entry) {
        decrement = Math.max(0, total - (entry.applied || 0));
        entry.applied = (entry.applied || 0) + decrement;
        entry.serverCount = total;
        entry.echoSeen = true;
        if (entry.httpDone) locallyDeletedCommentIds.delete(commentId);
      }
      return mapPostEverywhere(state, postId, (p) => ({
        ...p,
        commentCount:
          payload.commentCount != null
            ? payload.commentCount
            : Math.max(0, (p.commentCount || 0) - decrement),
        comments: withoutComments(p.comments, ids),
      }));
    });
  },

  /**
   * post:comment_updated / comment_updated — an edited comment or
   * reply. Payload may nest the comment ({ postId, comment }) or be
   * flat ({ postId, commentId, content, editedAt }); author fields
   * may ride on author/authorId like post:comment. Idempotent, so
   * the editor's own echo is harmless.
   */
  applyPostCommentUpdated: (payload = {}) => {
    const raw = payload.comment && typeof payload.comment === 'object' ? payload.comment : payload;
    const postId = String(
      payload.postId?.id || payload.postId?._id || payload.postId ||
        raw.postId?.id || raw.postId?._id || raw.postId || ''
    );
    const commentId = String(raw.id || raw._id || payload.commentId || '');
    if (!postId || !commentId || raw.content == null) return;
    const editedAt = raw.editedAt || payload.editedAt || raw.updatedAt || new Date().toISOString();
    const { author: payloadAuthor } = realtimeAuthor(raw);
    const update = (c) =>
      c.id === commentId
        ? {
            ...c,
            content: raw.content,
            editedAt,
            author: fillAuthor(c.author, payloadAuthor),
          }
        : c;
    set((state) =>
      mapPostEverywhere(state, postId, (p) => ({
        ...p,
        comments: (p.comments || []).map((c) => ({
          ...update(c),
          replies: (c.replies || []).map(update),
        })),
      }))
    );
  },

  applyPostDeleted: (payload = {}) => {
    const postId = String(payload.postId || payload.id || payload._id || '');
    if (!postId) return;
    set((state) => ({
      ...removePostEverywhere(state, postId),
      drafts: state.drafts.filter((d) => d.id !== postId),
    }));
  },
}));

// Keep currentUser in sync with the auth session.
useAuthStore.subscribe((state) => {
  const prev = useFeedStore.getState().currentUser;
  if (prev !== state.user) {
    // Account switch/logout: never carry another user's saved/reaction state.
    if ((prev?.id || null) !== (state.user?.id || null)) {
      for (const name of FEED_SLICE_NAMES) {
        sliceRequestSeq.set(name, (sliceRequestSeq.get(name) || 0) + 1);
        sliceAbortControllers.get(name)?.abort();
      }
      locallyDeletedCommentIds.clear();
      useFeedStore.setState({
        currentUser: state.user,
        posts: [],
        isLoading: false,
        isLoadingMore: false,
        loadMoreError: null,
        error: null,
        hasLoaded: false,
        feedParams: {},
        feedNextCursor: null,
        feedHasMore: false,
        feedSlices: emptySlices(),
        detailPost: null,
        savedPosts: [],
        savedLoaded: false,
        bookmarkedIds: [],
        userReactions: {},
        drafts: [],
        draftsLoaded: false,
        commentsMeta: {},
        reactorsByPost: {},
      });
    } else {
      useFeedStore.setState({ currentUser: state.user });
    }
  }
});
