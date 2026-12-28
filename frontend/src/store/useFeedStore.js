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
 * Pagination is server-side cursor based: loadFeed(params) replaces the
 * list with page 1 for that query, loadMoreFeed() appends the next page
 * using the stored params + nextCursor. A monotonically increasing
 * request id plus an AbortController guarantee a slow earlier response
 * (e.g. previous tab) can never overwrite a newer one.
 */
export const FEED_PAGE_SIZE = 10;
export const COMMENTS_PAGE_SIZE = 20;

let feedRequestSeq = 0;
let feedAbortController = null;
const commentsRequestSeq = new Map();

function isAbortError(error) {
  return error?.code === 'ERR_CANCELED' || error?.name === 'CanceledError' || error?.name === 'AbortError';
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
  const known = new Map(state.posts.map((p) => [p.id, p]));
  return items.map((post) => ({
    ...post,
    comments: known.get(post.id)?.comments?.length ? known.get(post.id).comments : post.comments,
  }));
}

export const useFeedStore = create((set, get) => ({
  currentUser: useAuthStore.getState().user,
  posts: [],
  drafts: [],
  draftsLoaded: false,
  isLoadingDrafts: false,
  userReactions: {}, // hydrated from API myReaction per viewer
  bookmarkedIds: [],
  savedPosts: [],
  savedLoaded: false,
  isLoading: false,
  isLoadingMore: false,
  loadMoreError: null,
  error: null,
  hasLoaded: false,
  feedParams: {},
  feedNextCursor: null,
  feedHasMore: false,
  commentsMeta: {}, // postId -> { nextCursor, hasMore, isLoadingMore }
  reactorsByPost: {}, // postId -> { items, isLoading, error }

  setCurrentUser: (user) => set({ currentUser: user }),

  loadFeed: async (params = {}, { append = false } = {}) => {
    const state = get();
    if (append && (state.isLoadingMore || state.isLoading || !state.feedHasMore)) return [];
    const requestId = ++feedRequestSeq;
    feedAbortController?.abort();
    const controller = new AbortController();
    feedAbortController = controller;

    const { cursor: _ignored, ...baseParams } = append ? state.feedParams : params;
    const requestParams = {
      limit: FEED_PAGE_SIZE,
      ...baseParams,
      ...(append && state.feedNextCursor ? { cursor: state.feedNextCursor } : {}),
    };

    if (append) set({ isLoadingMore: true, loadMoreError: null });
    else set({ isLoading: true, error: null, loadMoreError: null });

    try {
      const { items, nextCursor, hasMore } = await postsApi.list(requestParams, {
        signal: controller.signal,
      });
      if (requestId !== feedRequestSeq) return []; // superseded by a newer query
      set((current) => {
        const page = withPreservedComments(current, items);
        let posts;
        if (append) {
          const seen = new Set(current.posts.map((p) => p.id));
          posts = [...current.posts, ...page.filter((p) => !seen.has(p.id))];
        } else {
          // Replace (not merge) so switching tabs/categories never shows
          // stale posts from the previous query.
          posts = page;
        }
        return {
          posts,
          ...viewerStateFor(current, items),
          isLoading: false,
          isLoadingMore: false,
          hasLoaded: true,
          feedParams: append ? current.feedParams : { ...params },
          feedNextCursor: nextCursor,
          feedHasMore: hasMore,
        };
      });
      return items;
    } catch (error) {
      if (requestId !== feedRequestSeq || isAbortError(error)) return [];
      if (append) set({ isLoadingMore: false, loadMoreError: error });
      else set({ isLoading: false, error });
      throw error;
    }
  },

  loadMoreFeed: async () => get().loadFeed({}, { append: true }),

  /** Saved list is fetched once (or on demand), never per feed-tab change. */
  loadSaved: async ({ force = false } = {}) => {
    if (get().savedLoaded && !force) return get().savedPosts;
    const { items } = await postsApi.list({ feed: 'saved', limit: 50 });
    // Kept separate from `posts` so saved items never leak into a
    // following/category feed list.
    set({ savedPosts: items, bookmarkedIds: items.map((p) => p.id), savedLoaded: true });
    return items;
  },

  loadDrafts: async () => {
    set({ isLoadingDrafts: true });
    try {
      const { items } = await postsApi.listDrafts();
      const me = get().currentUser;
      const drafts = items.map((draft) =>
        me && !draft.author?.fullName
          ? {
              ...draft,
              author: {
                id: me.id,
                fullName: me.fullName,
                username: me.username,
                avatarUrl: me.avatarUrl || '',
                role: me.role,
              },
            }
          : draft
      );
      set({ drafts, draftsLoaded: true, isLoadingDrafts: false });
      return drafts;
    } catch (error) {
      set({ isLoadingDrafts: false });
      throw error;
    }
  },

  loadPost: async (postId) => {
    const post = await postsApi.getById(postId);
    set((state) => ({
      ...viewerStateFor(state, [post]),
      posts: state.posts.some((p) => p.id === post.id)
        ? state.posts.map((p) => (p.id === post.id ? { ...post, comments: p.comments } : p))
        : [post, ...state.posts],
    }));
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
        posts: state.posts.map((p) => {
          if (p.id !== postId) return p;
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
    set((state) => ({
      posts: state.posts.map((p) =>
        p.id === postId
          ? { ...p, shareCount: shareCount != null ? shareCount : (p.shareCount || 0) + 1 }
          : p
      ),
      savedPosts: state.savedPosts.map((p) =>
        p.id === postId
          ? { ...p, shareCount: shareCount != null ? shareCount : (p.shareCount || 0) + 1 }
          : p
      ),
    }));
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
    const withAuthor = me
      ? {
          ...post,
          author: {
            id: me.id,
            fullName: me.fullName,
            username: me.username,
            avatarUrl: me.avatarUrl || '',
            role: me.role,
          },
        }
      : post;
    set((state) => ({ posts: [withAuthor, ...state.posts] }));
    return withAuthor;
  },

  saveDraft: async ({ content, postType, category, visibility, bookMeta, media }) => {
    const draft = await postsApi.create({
      content,
      postType: postType || 'general',
      category,
      visibility: visibility || 'public',
      status: 'draft',
      ...(bookMeta?.title ? { bookMeta } : {}),
      ...(media?.length ? { media } : {}),
    });
    set((state) => ({ drafts: [draft, ...state.drafts], draftsLoaded: true }));
    return draft;
  },

  deleteDraft: async (draftId) => {
    await postsApi.remove(draftId);
    set((state) => ({ drafts: state.drafts.filter((d) => d.id !== draftId) }));
  },

  publishDraft: async (draftId) => {
    const published = await postsApi.update(draftId, { status: 'published' });
    const me = get().currentUser;
    const withAuthor = me
      ? {
          ...published,
          author: {
            id: me.id,
            fullName: me.fullName,
            username: me.username,
            avatarUrl: me.avatarUrl || '',
            role: me.role,
          },
        }
      : published;
    set((state) => ({
      drafts: state.drafts.filter((d) => d.id !== draftId),
      posts: [withAuthor, ...state.posts],
    }));
    return withAuthor;
  },

  updatePost: async (postId, updates) => {
    const { content, category, visibility, status } = updates;
    const post = await postsApi.update(postId, { content, category, visibility, status });
    set((state) => ({
      posts: state.posts.map((p) =>
        p.id === postId ? { ...p, ...post, author: p.author, comments: p.comments } : p
      ),
    }));
    return post;
  },

  deletePost: async (postId) => {
    await postsApi.remove(postId);
    set((state) => ({
      posts: state.posts.filter((p) => p.id !== postId),
      savedPosts: state.savedPosts.filter((p) => p.id !== postId),
      bookmarkedIds: state.bookmarkedIds.filter((id) => id !== postId),
    }));
  },

  togglePinPost: async (postId) => {
    const { isPinned } = await postsApi.togglePin(postId);
    set((state) => ({
      posts: state.posts.map((p) => (p.id === postId ? { ...p, isPinned } : p)),
    }));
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
        // Keep the cached saved list in sync so it never needs a refetch
        // just because a bookmark toggled in the feed.
        const known = state.posts.find((p) => p.id === postId);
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
        const adjust = (post) => {
          if (post.id !== postId) return post;
          const reactions = { ...post.reactions };
          if (prev && reactions[prev] > 0) reactions[prev] -= 1;
          if (next) reactions[next] = (reactions[next] || 0) + 1;
          return { ...post, reactions };
        };
        return {
          userReactions,
          posts: state.posts.map(adjust),
          savedPosts: state.savedPosts.map(adjust),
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
    set((state) => ({
      posts: state.posts.map((p) =>
        p.id === postId
          ? { ...p, comments: [...(p.comments || []), withAuthor], commentCount: (p.commentCount || 0) + 1 }
          : p
      ),
    }));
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
    set((state) => ({
      posts: state.posts.map((p) =>
        p.id === postId
          ? {
              ...p,
              commentCount: (p.commentCount || 0) + 1,
              comments: (p.comments || []).map((c) =>
                c.id === parentCommentId
                  ? { ...c, replies: [...(c.replies || []), withAuthor] }
                  : c
              ),
            }
          : p
      ),
    }));
    return withAuthor;
  },

  editComment: async (postId, commentId, newContent, parentCommentId = null) => {
    await commentsApi.update(commentId, newContent);
    set((state) => ({
      posts: state.posts.map((p) => {
        if (p.id !== postId) return p;
        return {
          ...p,
          comments: (p.comments || []).map((c) => {
            if (!parentCommentId && c.id === commentId) return { ...c, content: newContent };
            if (parentCommentId && c.id === parentCommentId) {
              return {
                ...c,
                replies: (c.replies || []).map((r) =>
                  r.id === commentId ? { ...r, content: newContent } : r
                ),
              };
            }
            return c;
          }),
        };
      }),
    }));
  },

  deleteComment: async (postId, commentId, parentCommentId = null) => {
    await commentsApi.remove(commentId);
    set((state) => ({
      posts: state.posts.map((p) => {
        if (p.id !== postId) return p;
        if (!parentCommentId) {
          const removed = (p.comments || []).find((c) => c.id === commentId);
          const removedCount = 1 + (removed?.replies?.length || 0);
          return {
            ...p,
            commentCount: Math.max(0, (p.commentCount || 0) - removedCount),
            comments: (p.comments || []).filter((c) => c.id !== commentId),
          };
        }
        return {
          ...p,
          commentCount: Math.max(0, (p.commentCount || 0) - 1),
          comments: (p.comments || []).map((c) =>
            c.id === parentCommentId
              ? { ...c, replies: (c.replies || []).filter((r) => r.id !== commentId) }
              : c
          ),
        };
      }),
    }));
  },

  toggleCommentLike: async (postId, commentId, parentCommentId = null) => {
    const { reacted } = await commentsApi.toggleReaction(commentId, 'like');
    const adjust = (c) => ({
      ...c,
      likedByMe: reacted,
      likeCount: Math.max(0, (c.likeCount || 0) + (reacted ? 1 : -1)),
    });
    set((state) => ({
      posts: state.posts.map((p) => {
        if (p.id !== postId) return p;
        return {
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
        };
      }),
    }));
    return reacted;
  },

  reportContent: async ({ targetType, targetId, reason = 'other', details = '' }) =>
    reportsApi.create({ targetType, targetId, reason, details }),
}));

// Keep currentUser in sync with the auth session.
useAuthStore.subscribe((state) => {
  const prev = useFeedStore.getState().currentUser;
  if (prev !== state.user) {
    // Account switch/logout: never carry another user's saved/reaction state.
    if ((prev?.id || null) !== (state.user?.id || null)) {
      feedRequestSeq += 1;
      feedAbortController?.abort();
      useFeedStore.setState({
        currentUser: state.user,
        posts: [],
        savedPosts: [],
        savedLoaded: false,
        bookmarkedIds: [],
        userReactions: {},
        drafts: [],
        draftsLoaded: false,
        feedParams: {},
        feedNextCursor: null,
        feedHasMore: false,
        commentsMeta: {},
        reactorsByPost: {},
        hasLoaded: false,
        error: null,
      });
    } else {
      useFeedStore.setState({ currentUser: state.user });
    }
  }
});
