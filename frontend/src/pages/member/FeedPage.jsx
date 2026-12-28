import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { ArrowUp, Bookmark, PenSquare } from 'lucide-react';
import { PostComposer } from '@/components/posts/PostComposer';
import { PostCard } from '@/components/posts/PostCard';
import { Button } from '@/components/common/Button';
import { Avatar } from '@/components/common/Avatar';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState } from '@/components/common/QueryState';
import { PostCardSkeleton } from '@/components/common/Skeleton';
import { useFeedStore } from '@/store/useFeedStore';
import { useTranslation } from '@/hooks/useTranslation';
import { getSocket } from '@/services/socketClient';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';

const FEED_TABS = [
  { key: 'all', bn: 'সব পোস্ট', en: 'All Posts' },
  { key: 'latest', bn: 'সর্বশেষ', en: 'Latest' },
  { key: 'popular', bn: 'জনপ্রিয়', en: 'Popular' },
  { key: 'discussion', bn: 'আলোচনা', en: 'Discussions' },
  { key: 'review', bn: 'বই পর্যালোচনা', en: 'Book Reviews' },
  { key: 'literature', bn: 'সাহিত্য', en: 'Literature' },
  { key: 'question', bn: 'প্রশ্ন', en: 'Questions' },
  { key: 'announcement', bn: 'ঘোষণা', en: 'Announcements' },
  { key: 'mine', bn: 'আমার পোস্ট', en: 'My Posts' },
  { key: 'following', bn: 'অনুসরণকৃত', en: 'Following' },
];

const LITERATURE_CATEGORIES = [
  'bangla-sahitya',
  'english-literature',
  'world-literature',
  'poetry',
  'novel',
  'short-story',
];

/** Every tab is a server query now — no client-side filtering/slicing. */
function paramsForTab(tab, currentUserId) {
  switch (tab) {
    case 'latest':
      return { feed: 'latest' };
    case 'popular':
      return { feed: 'popular' };
    case 'discussion':
      return { postType: 'discussion' };
    case 'review':
      return { postType: 'review' };
    case 'literature':
      // Contract takes a single category; comma list lets the backend
      // match any of them. Sent as-is, defensively.
      return { category: LITERATURE_CATEGORIES.join(',') };
    case 'question':
      return { postType: 'question' };
    case 'announcement':
      return { postType: 'announcement' };
    case 'mine':
      return currentUserId ? { feed: 'mine', authorId: currentUserId } : { feed: 'mine' };
    case 'following':
      return { feed: 'following' };
    default:
      return { feed: 'all' };
  }
}

/**
 * View state that survives unmount (module scope = SPA lifetime):
 * the active tab and scroll position, so navigating to a post /
 * profile and coming back restores the feed exactly where it was
 * left instead of refetching page 1 at the top. Keyed by user id —
 * an account switch starts fresh.
 */
const feedViewState = { userId: null, tab: 'all', scrollY: 0 };

export function FeedPage() {
  const { isBangla } = useTranslation();
  const posts = useFeedStore((s) => s.posts);
  const currentUser = useFeedStore((s) => s.currentUser);
  const bookmarkedCount = useFeedStore((s) => s.bookmarkedIds.length);
  const isLoading = useFeedStore((s) => s.isLoading);
  const isLoadingMore = useFeedStore((s) => s.isLoadingMore);
  const loadMoreError = useFeedStore((s) => s.loadMoreError);
  const feedHasMore = useFeedStore((s) => s.feedHasMore);
  const error = useFeedStore((s) => s.error);
  const loadFeed = useFeedStore((s) => s.loadFeed);
  const loadMoreFeed = useFeedStore((s) => s.loadMoreFeed);
  const loadSaved = useFeedStore((s) => s.loadSaved);
  const loadedQueryKey = useFeedStore((s) => s.feedSlices.main.loadedQueryKey);
  const hasLoaded = useFeedStore((s) => s.hasLoaded);

  // On (re)mount, decide synchronously whether the main slice
  // already holds this tab's posts (back navigation): if so it is
  // preserved as-is — appended pages, cursor and all — and the
  // saved scroll position is restored. No refetch/replace.
  const [initialView] = useState(() => {
    const state = useFeedStore.getState();
    const uid = state.currentUser?.id || null;
    const tab = feedViewState.userId === uid ? feedViewState.tab : 'all';
    const key = JSON.stringify(paramsForTab(tab, uid));
    const slice = state.feedSlices.main;
    return {
      tab,
      preserved:
        slice.hasLoaded && slice.loadedQueryKey === key && slice.queryKey === key,
      scrollY: feedViewState.userId === uid ? feedViewState.scrollY : 0,
    };
  });
  const [activeTab, setActiveTab] = useState(initialView.tab);
  const [newPostsAvailable, setNewPostsAvailable] = useState(false);
  const sentinelRef = useRef(null);
  const topRef = useRef(null);
  const restoredRef = useRef(false);
  const restoringRef = useRef(false);

  const selectTab = useCallback((tab) => {
    feedViewState.tab = tab;
    feedViewState.scrollY = 0;
    setActiveTab(tab);
    window.scrollTo(0, 0);
  }, []);

  const reloadTop = useCallback(() => {
    setNewPostsAvailable(false);
    feedViewState.scrollY = 0;
    return loadFeed(paramsForTab(activeTab, currentUser?.id)).catch(() => {});
  }, [activeTab, currentUser?.id, loadFeed]);

  useEffect(() => {
    const uid = currentUser?.id || null;
    if (feedViewState.userId && uid && feedViewState.userId !== uid) {
      // Account switch: the store reset its slices; reset the view.
      feedViewState.userId = uid;
      feedViewState.tab = 'all';
      feedViewState.scrollY = 0;
      if (activeTab !== 'all') {
        setActiveTab('all');
        return;
      }
    }
    if (uid) feedViewState.userId = uid;
    feedViewState.tab = activeTab;
    const params = paramsForTab(activeTab, uid);
    const key = JSON.stringify(params);
    const slice = useFeedStore.getState().feedSlices.main;
    const preserved =
      slice.hasLoaded && slice.loadedQueryKey === key && slice.queryKey === key;
    if (!preserved) {
      loadFeed(params).catch(() => {});
    }
    // Saved/bookmark state loads once (cached in store); tab switches
    // must not refetch it.
    loadSaved().catch(() => {});
  }, [activeTab, currentUser?.id, loadFeed, loadSaved]);

  // Track scroll continuously (unmount cleanup can run after the
  // browser has already clamped scroll for the next page).
  useEffect(() => {
    const onScroll = () => {
      if (!restoringRef.current) feedViewState.scrollY = window.scrollY;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  // Restore scroll once the preserved slice is on screen. Layout
  // effect + rAF: before paint when posts are already in the
  // store, and again next frame in case media/layout shifted.
  useLayoutEffect(() => {
    if (restoredRef.current || !initialView.preserved || initialView.scrollY <= 0) return;
    if (!hasLoaded || (isLoading && posts.length === 0)) return;
    restoredRef.current = true;
    const y = initialView.scrollY;
    restoringRef.current = true;
    window.scrollTo(0, y);
    requestAnimationFrame(() => {
      window.scrollTo(0, y);
      feedViewState.scrollY = y;
      restoringRef.current = false;
    });
  }, [initialView, hasLoaded, isLoading, posts.length]);

  // Infinite scroll: fetch the next cursor page as the sentinel nears.
  useEffect(() => {
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting) && !loadMoreError) {
          loadMoreFeed().catch(() => {});
        }
      },
      { rootMargin: '600px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [loadMoreFeed, feedHasMore, posts.length, isLoading, isLoadingMore, loadMoreError]);

  // "New posts available" pill — defensive: listen for either event name
  // the backend may emit; ignore our own posts (already prepended).
  useEffect(() => {
    const socket = getSocket();
    const onNewPost = (payload) => {
      const authorId = payload?.authorId?._id || payload?.authorId?.id || payload?.authorId || payload?.post?.authorId;
      const postId = payload?.postId || payload?.post?.id || payload?.post?._id || payload?.id;
      if (authorId && currentUser?.id && String(authorId) === String(currentUser.id)) return;
      if (postId && useFeedStore.getState().posts.some((p) => p.id === String(postId))) return;
      setNewPostsAvailable(true);
    };
    socket.on('feed:new-post', onNewPost);
    socket.on('post:new', onNewPost);
    return () => {
      socket.off('feed:new-post', onNewPost);
      socket.off('post:new', onNewPost);
    };
  }, [currentUser?.id]);

  // Active-author strip is a snapshot of the first loaded page: it
  // must not reshuffle/disappear on every tab switch or load-more.
  const [activeAuthorsSnapshot, setActiveAuthorsSnapshot] = useState({ userId: null, authors: [] });
  const activeAuthors =
    activeAuthorsSnapshot.userId === (currentUser?.id || null) ? activeAuthorsSnapshot.authors : [];
  useEffect(() => {
    if (activeAuthors.length > 0 || isLoading || posts.length === 0) return;
    const seen = new Map();
    posts.forEach((post) => { if (post.author?.id && !seen.has(post.author.id)) seen.set(post.author.id, post.author); });
    if (seen.size > 0) {
      setActiveAuthorsSnapshot({ userId: currentUser?.id || null, authors: [...seen.values()].slice(0, 10) });
    }
  }, [activeAuthors.length, currentUser?.id, isLoading, posts]);

  // Tab switch: the slice still holds the previous tab's posts until
  // the new query lands (loadedQueryKey tracks whose posts these
  // are). Show skeletons for the new tab instead of dimming the old
  // tab's posts; a same-tab reload keeps its posts visible.
  const currentQueryKey = JSON.stringify(paramsForTab(activeTab, currentUser?.id));
  const isTabSwitchLoading = isLoading && loadedQueryKey !== currentQueryKey;
  const showSkeletons = isTabSwitchLoading || (isLoading && posts.length === 0);
  const showError = Boolean(error) && (posts.length === 0 || loadedQueryKey !== currentQueryKey);
  const showEmpty = !isLoading && posts.length === 0 && loadedQueryKey === currentQueryKey;

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'কমিউনিটি ফিড — পাঠশালা CBS' : 'Community Feed — Pathshala CBS'}
        </title>
      </Helmet>

      <div ref={topRef} className="space-y-4 max-w-[680px] mx-auto w-full">
        {activeAuthors.length > 0 && (
          <div className="flex gap-3 overflow-x-auto pb-1 px-0.5" aria-label={isBangla ? 'সক্রিয় সদস্য' : 'Active members'}>
            {activeAuthors.map((author) => (
              <Link key={author.id} to={`/members/${author.username || author.id}`} className="flex w-[72px] shrink-0 flex-col items-center gap-1.5 group">
                <span className="rounded-full p-[2.5px] bg-gradient-to-tr from-accent to-secondary group-hover:scale-[1.03] transition-transform">
                  <span className="block rounded-full border-2 border-surface overflow-hidden"><Avatar name={author.fullName || author.name || 'সদস্য'} src={author.avatarUrl} size="lg" /></span>
                </span>
                <span className="w-full truncate text-center text-[11px] font-medium text-ink-muted">{author.fullName || author.name}</span>
              </Link>
            ))}
          </div>
        )}
        <PostComposer compact onPublished={() => selectTab('all')} />

        {/* Feed category tabs */}
        <div
          className="flex items-center gap-1.5 overflow-x-auto pb-1 card-surface !rounded-2xl px-2 py-2"
          role="tablist"
          aria-label="Feed categories"
        >
          {FEED_TABS.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectTab(tab.key)}
                className={cn(
                  'px-3 py-1.5 rounded-full text-xs sm:text-[13px] font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0',
                  active
                    ? 'bg-primary text-white shadow-sm'
                    : 'text-ink-muted hover:text-ink hover:bg-surface-muted'
                )}
              >
                {isBangla ? tab.bn : tab.en}
              </button>
            );
          })}
          <Link to={ROUTES.SAVED_POSTS} className="ml-auto inline-flex shrink-0 items-center gap-1 px-3 py-1.5 rounded-full text-xs sm:text-[13px] font-semibold text-ink-muted hover:text-ink hover:bg-surface-muted">
            <Bookmark className="h-3.5 w-3.5" />{isBangla ? `সংরক্ষিত (${bookmarkedCount})` : `Saved (${bookmarkedCount})`}
          </Link>
        </div>

        {newPostsAvailable && (
          <div className="sticky top-20 z-30 flex justify-center">
            <button
              type="button"
              onClick={() => {
                topRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                reloadTop();
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs sm:text-sm font-semibold text-white shadow-lg hover:bg-primary-hover cursor-pointer"
            >
              <ArrowUp className="h-3.5 w-3.5" />
              {isBangla ? 'নতুন পোস্ট এসেছে — দেখুন' : 'New posts available'}
            </button>
          </div>
        )}

        {/* Posts stream */}
        {showSkeletons ? (
          <div className="space-y-4" aria-busy="true">
            <PostCardSkeleton />
            <PostCardSkeleton />
            <PostCardSkeleton />
          </div>
        ) : showError ? (
          <ErrorState error={error} onRetry={reloadTop} />
        ) : showEmpty ? (
          <EmptyState
            icon={PenSquare}
            title={isBangla ? 'এই বিভাগে এখনো কোনো পোস্ট নেই' : 'No posts in this view yet'}
            description={
              isBangla
                ? 'প্রথম পোস্টটি লিখে পাঠশালায় আলোচনা শুরু করুন।'
                : 'Start the conversation by publishing the first post here.'
            }
            action={
              <Link to={ROUTES.CREATE_POST}>
                <Button variant="primary" size="sm">
                  {isBangla ? 'নতুন পোস্ট লিখুন' : 'Create Post'}
                </Button>
              </Link>
            }
          />
        ) : (
          <div className="space-y-4" aria-busy={isLoading}>
            {posts.map((post) => (
              <PostCard key={post.id} post={post} />
            ))}

            {/* Infinite-scroll sentinel + fallbacks */}
            <div ref={sentinelRef} aria-hidden="true" className="h-1" />
            {isLoadingMore && <PostCardSkeleton />}
            {loadMoreError && !isLoadingMore && (
              <div className="flex justify-center pt-1">
                <Button variant="outline" size="sm" onClick={() => loadMoreFeed().catch(() => {})}>
                  {isBangla ? 'আরও পোস্ট লোড করা যায়নি — আবার চেষ্টা করুন' : 'Could not load more — retry'}
                </Button>
              </div>
            )}
            {!feedHasMore && posts.length > 0 && !isLoading && (
              <p className="text-center text-xs text-ink-muted py-2">
                {isBangla ? 'সব পোস্ট দেখা শেষ।' : 'You are all caught up.'}
              </p>
            )}
          </div>
        )}
      </div>
    </>
  );
}
