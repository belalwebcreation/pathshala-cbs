import { create } from 'zustand';
import { commentsApi, postsApi, reportsApi } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';

/**
 * Feed state backed by /api/v1/posts + /api/v1/comments (Phase 12).
 * Starts empty; pages call loadFeed()/loadSaved()/loadPost() and render
 * Skeleton / EmptyState / error from isLoading + error. Mutations call
 * the API first (reactions/bookmarks are optimistic with rollback) and
 * throw normalized { status, message } errors for the UI to toast.
 */
export const useFeedStore = create((set, get) => ({
  currentUser: useAuthStore.getState().user,
  posts: [],
  drafts: [],
  userReactions: {}, // hydrated from API myReaction per viewer
  bookmarkedIds: [],
  savedPosts: [],
  isLoading: false,
  error: null,
  hasLoaded: false,

  setCurrentUser: (user) => set({ currentUser: user }),

  loadFeed: async (params = {}) => {
    set({ isLoading: true, error: null });
    try {
      const { items } = await postsApi.list({ page: 1, limit: 50, ...params });
      set((state) => {
        const known = new Map(state.posts.map((p) => [p.id, p]));
        const merged = items.map((post) => ({
          ...post,
          comments: known.get(post.id)?.comments?.length
            ? known.get(post.id).comments
            : post.comments,
        }));
        // Replace (not merge) so switching tabs/categories never shows
        // stale posts from the previous query.
        const userReactions = { ...state.userReactions };
        const bookmarked = new Set(state.bookmarkedIds);
        merged.forEach((post) => {
          if (post.myReaction) userReactions[post.id] = post.myReaction;
          else delete userReactions[post.id];
          if (post.isBookmarked) bookmarked.add(post.id); else bookmarked.delete(post.id);
        });
        return { posts: merged, userReactions, bookmarkedIds: [...bookmarked], isLoading: false, hasLoaded: true };
      });
      return items;
    } catch (error) {
      set({ isLoading: false, error });
      throw error;
    }
  },

  loadSaved: async () => {
    const { items } = await postsApi.list({ feed: 'saved', page: 1, limit: 50 });
    // Kept separate from `posts` so saved items never leak into a
    // following/category feed list.
    set({ savedPosts: items, bookmarkedIds: items.map((p) => p.id) });
    return items;
  },

  loadPost: async (postId) => {
    const post = await postsApi.getById(postId);
    set((state) => {
      const userReactions = { ...state.userReactions };
      if (post.myReaction) userReactions[post.id] = post.myReaction;
      else delete userReactions[post.id];
      const bookmarked = new Set(state.bookmarkedIds);
      if (post.isBookmarked) bookmarked.add(post.id); else bookmarked.delete(post.id);
      return {
        userReactions,
        bookmarkedIds: [...bookmarked],
        posts: state.posts.some((p) => p.id === post.id)
          ? state.posts.map((p) => (p.id === post.id ? { ...post, comments: p.comments } : p))
          : [post, ...state.posts],
      };
    });
    return post;
  },

  loadComments: async (postId) => {
    const { items } = await postsApi.listComments(postId, { page: 1, limit: 50 });
    set((state) => ({
      posts: state.posts.map((p) => (p.id === postId ? { ...p, comments: items } : p)),
    }));
    return items;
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

  saveDraft: async ({ content, postType, category, visibility }) => {
    const draft = await postsApi.create({
      content,
      postType: postType || 'general',
      category,
      visibility: visibility || 'public',
      status: 'draft',
    });
    set((state) => ({ drafts: [draft, ...state.drafts] }));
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

  // No share-count endpoint exists; sharing only copies the link.
  incrementShare: () => false,

  toggleBookmark: async (postId) => {
    const wasBookmarked = get().bookmarkedIds.includes(postId);
    set((state) => ({
      bookmarkedIds: wasBookmarked
        ? state.bookmarkedIds.filter((id) => id !== postId)
        : [postId, ...state.bookmarkedIds],
    }));
    try {
      const { bookmarked } = await postsApi.toggleBookmark(postId);
      set((state) => ({
        bookmarkedIds: bookmarked
          ? [...new Set([postId, ...state.bookmarkedIds])]
          : state.bookmarkedIds.filter((id) => id !== postId),
      }));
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
          posts: state.posts.map((post) => {
            if (post.id !== postId) return post;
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
          return { ...p, comments: (p.comments || []).filter((c) => c.id !== commentId) };
        }
        return {
          ...p,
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
      useFeedStore.setState({ currentUser: state.user, posts: [], savedPosts: [], bookmarkedIds: [], userReactions: {}, drafts: [] });
    } else {
      useFeedStore.setState({ currentUser: state.user });
    }
  }
});
