import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  Ban,
  Bookmark,
  BookOpen,
  Calendar,
  Copy,
  FileText,
  Flag,
  MapPin,
  Lock,
  MessageSquare,
  Pencil,
  Settings,
  Share2,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Avatar } from '@/components/common/Avatar';
import { Button } from '@/components/common/Button';
import { FollowButton } from '@/components/common/FollowButton';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyState } from '@/components/common/EmptyState';
import { PostCardSkeleton } from '@/components/common/Skeleton';
import { ErrorState, LoadingState } from '@/components/common/QueryState';
import { useMessagingStore } from '@/store/useMessagingStore';
import { useAuthStore } from '@/store/useAuthStore';
import { reportsApi, usersApi } from '@/services/api';
import { PostCard } from '@/components/posts/PostCard';
import { useMemberStore } from '@/store/useMemberStore';
import { useFeedStore } from '@/store/useFeedStore';
import { useTranslation } from '@/hooks/useTranslation';
import { BOOK_GENRES, READING_INTERESTS } from '@/constants/onboarding';
import { ROUTES } from '@/constants/routes';
import { getReactionTotal, POST_TYPE_LABELS } from '@/utils/reactions';
import { presenceLabel } from '@/utils/presence';
import { cn, formatRelativeDate } from '@/utils/cn';
import {
  followBackRequiredText,
  isFollowBackRequired,
} from '@/utils/followGate';

const PROFILE_TABS = [
  { key: 'posts', bn: 'পোস্ট', en: 'Posts' },
  { key: 'comments', bn: 'মন্তব্য', en: 'Comments' },
  { key: 'reviews', bn: 'বই পর্যালোচনা', en: 'Book Reviews' },
  { key: 'readingLists', bn: 'পাঠতালিকা', en: 'Reading Lists' },
  { key: 'about', bn: 'বিস্তারিত', en: 'About' },
];

const POST_TYPE_FILTERS = ['general', 'discussion', 'review', 'question', 'quote', 'announcement'];

// Must match the backend Report reason enum.
const REPORT_REASONS = [
  { key: 'spam', bn: 'স্প্যাম', en: 'Spam' },
  { key: 'harassment', bn: 'হয়রানি', en: 'Harassment' },
  { key: 'hate_speech', bn: 'ঘৃণামূলক বক্তব্য', en: 'Hate speech' },
  { key: 'misinformation', bn: 'ভুল তথ্য', en: 'Misinformation' },
  { key: 'inappropriate', bn: 'অনুপযুক্ত আচরণ/কনটেন্ট', en: 'Inappropriate content' },
  { key: 'copyright', bn: 'কপিরাইট লঙ্ঘন', en: 'Copyright violation' },
  { key: 'other', bn: 'অন্যান্য', en: 'Other' },
];

const SHELF_LABELS = {
  reading: { bn: 'পড়ছি', en: 'Currently Reading', tone: 'secondary' },
  want: { bn: 'পড়ব', en: 'Want to Read', tone: 'primary' },
  completed: { bn: 'সম্পন্ন', en: 'Completed', tone: 'success' },
  favorite: { bn: 'প্রিয় বই', en: 'Favorites', tone: 'accent' },
};

const EMPTY_PROFILE_LIST = {
  items: [],
  hasMore: false,
  isLoading: false,
  isLoadingMore: false,
  error: null,
  loadMoreError: null,
  loaded: false,
};

/**
 * One profile sub-resource tab (reviews / reading lists) backed by
 * GET /users/:id/reviews|reading-lists: cursor-paginated, loaded
 * when its tab first opens, reset when the profile changes so one
 * member's rows never show on another's profile.
 */
function useProfileList(memberId, active, kind, ownerUsername) {
  const ref = useRef({ userId: null, items: [], nextCursor: null, hasMore: false, page: 0, loaded: false, busy: false });
  const seqRef = useRef(0);
  const [view, setView] = useState(EMPTY_PROFILE_LIST);

  const load = useCallback(
    async (append = false) => {
      if (!memberId) return;
      const current = ref.current;
      if (current.busy) return;
      if (append && (!current.loaded || !current.hasMore || current.userId !== memberId)) return;
      const seq = (seqRef.current += 1);
      ref.current = { ...current, userId: memberId, busy: true };
      setView((v) => ({
        ...v,
        ...(append
          ? { isLoadingMore: true, loadMoreError: null }
          : { isLoading: true, error: null }),
      }));
      try {
        const params = {
          limit: kind === 'reviews' ? 20 : 50,
          ...(append && current.nextCursor ? { cursor: current.nextCursor } : {}),
          ...(append && !current.nextCursor ? { page: current.page + 1 } : {}),
        };
        const result =
          kind === 'reviews'
            ? await usersApi.listReviews(memberId, params)
            : await usersApi.listReadingLists(memberId, params, {}, ownerUsername);
        if (seqRef.current !== seq) return;
        const seen = new Set(append ? current.items.map((i) => i.id) : []);
        const items = [
          ...(append ? current.items : []),
          ...result.items.filter((i) => !seen.has(i.id)),
        ];
        ref.current = {
          userId: memberId,
          items,
          nextCursor: result.nextCursor,
          hasMore: result.hasMore,
          page: append ? current.page + 1 : 1,
          loaded: true,
          busy: false,
        };
        setView({
          items,
          hasMore: result.hasMore,
          isLoading: false,
          isLoadingMore: false,
          error: null,
          loadMoreError: null,
          loaded: true,
        });
      } catch (err) {
        if (seqRef.current !== seq) return;
        ref.current = { ...ref.current, busy: false };
        setView((v) => ({
          ...v,
          isLoading: false,
          isLoadingMore: false,
          ...(append ? { loadMoreError: err } : { error: err, loaded: true }),
        }));
      }
    },
    [memberId, kind, ownerUsername]
  );

  useEffect(() => {
    if (!memberId) return;
    if (ref.current.userId !== memberId) {
      seqRef.current += 1;
      ref.current = { userId: memberId, items: [], nextCursor: null, hasMore: false, page: 0, loaded: false, busy: false };
      setView(EMPTY_PROFILE_LIST);
    }
    if (active && !ref.current.loaded) load(false);
  }, [memberId, active, load]);

  const removeItem = useCallback((id) => {
    ref.current = { ...ref.current, items: ref.current.items.filter((i) => i.id !== id) };
    setView((v) => ({ ...v, items: v.items.filter((i) => i.id !== id) }));
  }, []);

  return { view, loadMore: () => load(true), retry: () => load(false), removeItem };
}

export function ProfilePage() {
  const { username } = useParams();
  const { isBangla, lang } = useTranslation();

  const currentUsername = useMemberStore((s) => s.currentUsername);
  const members = useMemberStore((s) => s.members);
  const followingUsernames = useMemberStore((s) => s.followingUsernames);
  const blockedUsernames = useMemberStore((s) => s.blockedUsernames);
  const toggleFollow = useMemberStore((s) => s.toggleFollow);
  const toggleBlock = useMemberStore((s) => s.toggleBlock);
  const loadProfile = useMemberStore((s) => s.loadProfile);
  const deleteBookReview = useMemberStore((s) => s.deleteBookReview);
  const viewerRole = useAuthStore((s) => s.user?.role);
  const isAdminViewer = viewerRole === 'admin' || viewerRole === 'super_admin';
  const savedCount = useFeedStore(
    (s) => s.savedPosts.filter((post) => s.bookmarkedIds.includes(post.id)).length
  );
  const draftsCount = useFeedStore((s) => s.drafts.length);
  const loadSaved = useFeedStore((s) => s.loadSaved);
  const loadDrafts = useFeedStore((s) => s.loadDrafts);
  const startDirectConversation = useMessagingStore((s) => s.startDirectConversation);
  const livePresenceById = useMessagingStore((s) => s.presenceById);
  const navigate = useNavigate();

  // Own slice: a profile's posts must not clobber the main feed.
  const posts = useFeedStore((s) => s.feedSlices.profile.posts);
  const isLoadingPosts = useFeedStore((s) => s.feedSlices.profile.isLoading);
  const isLoadingMorePosts = useFeedStore((s) => s.feedSlices.profile.isLoadingMore);
  const postsHasMore = useFeedStore((s) => s.feedSlices.profile.hasMore);
  const postsError = useFeedStore((s) => s.feedSlices.profile.error);
  const loadMorePostsError = useFeedStore((s) => s.feedSlices.profile.loadMoreError);
  const profileLoadedQueryKey = useFeedStore((s) => s.feedSlices.profile.loadedQueryKey);
  const loadFeed = useFeedStore((s) => s.loadFeed);
  const loadMoreFeed = useFeedStore((s) => s.loadMoreFeed);
  // Load state is keyed by username: navigating to another profile
  // never flashes the previous profile's error/not-found state.
  const [profileLoad, setProfileLoad] = useState({ key: null, loading: true, error: null });
  const [searchParams, setSearchParams] = useSearchParams();
  // Tab + post-type live in the URL (?tab=reviews&type=quote): deep
  // links work, Back restores the tab, and a profile link without
  // params resets to Posts.
  const tabParam = searchParams.get('tab');
  const activeTab = PROFILE_TABS.some((t) => t.key === tabParam) ? tabParam : 'posts';
  const typeParam = searchParams.get('type');
  const postTypeFilter = POST_TYPE_FILTERS.includes(typeParam) ? typeParam : '';
  const setActiveTab = useCallback(
    (tab) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (tab === 'posts') next.delete('tab');
          else next.set('tab', tab);
          return next;
        },
        { replace: false }
      );
    },
    [setSearchParams]
  );
  const setPostTypeFilter = useCallback(
    (type) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (type) next.set('type', type);
          else next.delete('type');
          return next;
        },
        { replace: true }
      );
    },
    [setSearchParams]
  );
  const [reportOpen, setReportOpen] = useState(false);
  const [blockConfirmOpen, setBlockConfirmOpen] = useState(false);
  const [isBlocking, setIsBlocking] = useState(false);
  const [lightbox, setLightbox] = useState(null); // { url, alt }
  const [reviewToDelete, setReviewToDelete] = useState(null);
  const [isDeletingReview, setIsDeletingReview] = useState(false);
  const [followList, setFollowList] = useState(null);
  const followListSeqRef = useRef(0);

  const targetUsername = username || currentUsername;
  const member = members.find((m) => m.username === targetUsername);
  const isLoading = profileLoad.key !== targetUsername || profileLoad.loading;
  const error = profileLoad.key === targetUsername ? profileLoad.error : null;

  const retryProfile = useCallback(() => {
    if (!targetUsername) return Promise.resolve();
    setProfileLoad({ key: targetUsername, loading: true, error: null });
    return loadProfile(targetUsername)
      .then(() => setProfileLoad({ key: targetUsername, loading: false, error: null }))
      .catch((err) => setProfileLoad({ key: targetUsername, loading: false, error: err }));
  }, [targetUsername, loadProfile]);

  useEffect(() => {
    retryProfile();
  }, [retryProfile]);

  const isOwn = targetUsername === currentUsername;
  const isFollowing = followingUsernames.includes(targetUsername);
  // API verdict (member.isBlocked) wins; session list is the fallback
  // for payloads that do not report block state.
  const isBlocked = member?.isBlocked ?? blockedUsernames.includes(targetUsername);

  // Unknown member: non-admins go back to the feed with a toast;
  // admins stay and see the not-found state (they may be checking a
  // removed/suspended account).
  const notFoundToastRef = useRef('');
  useEffect(() => {
    if (!username || isOwn || isAdminViewer || isLoading) return;
    if (error?.status !== 404 && member) return;
    if (!error && member) return;
    if (error && error.status !== 404) return;
    if (notFoundToastRef.current !== targetUsername) {
      notFoundToastRef.current = targetUsername;
      toast.error(
        isBangla ? 'সদস্যকে খুঁজে পাওয়া যায়নি।' : 'Member not found.'
      );
    }
    navigate(ROUTES.FEED, { replace: true });
  }, [username, isOwn, isAdminViewer, isLoading, error, member, targetUsername, isBangla, navigate]);

  // Own quick-hub counts (saved / drafts), loaded quietly.
  useEffect(() => {
    if (!isOwn) return;
    loadSaved().catch(() => {});
    loadDrafts().catch(() => {});
  }, [isOwn, loadSaved, loadDrafts]);

  // Lightbox: Escape closes.
  useEffect(() => {
    if (!lightbox) return undefined;
    const onKey = (event) => {
      if (event.key === 'Escape') setLightbox(null);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [lightbox]);

  const memberId = member?.id;
  const reviewsList = useProfileList(memberId, activeTab === 'reviews', 'reviews', targetUsername);
  const shelvesList = useProfileList(
    memberId,
    activeTab === 'readingLists',
    'readingLists',
    targetUsername
  );
  const profilePostsParams = useMemo(
    () => ({ authorId: memberId, ...(postTypeFilter ? { postType: postTypeFilter } : {}) }),
    [memberId, postTypeFilter]
  );
  useEffect(() => {
    if (memberId) loadFeed(profilePostsParams, { slice: 'profile' }).catch(() => {});
  }, [memberId, profilePostsParams, loadFeed]);

  const memberPosts = useMemo(
    () =>
      posts.filter(
        (p) =>
          // Author id is authoritative (survives username changes);
          // username only as a fallback for unpopulated authors.
          (memberId && String(p.author.id) === String(memberId)) ||
          (!p.author.id && p.author.username === targetUsername)
      ).filter((p) => !postTypeFilter || p.postType === postTypeFilter),
    [posts, memberId, targetUsername, postTypeFilter]
  );

  // The slice may still hold the previous profile's page while this
  // one loads; only paginate/show-empty once it belongs to this query.
  const postsBelongToMember =
    Boolean(memberId) &&
    profileLoadedQueryKey === JSON.stringify(profilePostsParams);

  /* ----- Comments tab: GET /users/:id/comments, cursor paginated.
     (Deriving from loaded posts' threads showed almost nothing:
     threads are only fetched when a card's comments open.) ----- */
  const commentsRef = useRef({
    userId: null,
    items: [],
    nextCursor: null,
    hasMore: false,
    page: 0,
    loaded: false,
    busy: false,
  });
  const [commentsView, setCommentsView] = useState({
    items: [],
    hasMore: false,
    isLoading: false,
    isLoadingMore: false,
    error: null,
    loadMoreError: null,
    loaded: false,
  });
  const commentsSeqRef = useRef(0);

  const loadProfileComments = useCallback(
    async (append = false) => {
      if (!memberId) return;
      const current = commentsRef.current;
      if (current.busy) return;
      if (append && (!current.loaded || !current.hasMore || current.userId !== memberId)) return;
      const seq = (commentsSeqRef.current += 1);
      commentsRef.current = { ...current, busy: true };
      setCommentsView((v) => ({
        ...v,
        ...(append
          ? { isLoadingMore: true, loadMoreError: null }
          : { isLoading: true, error: null }),
      }));
      try {
        const result = await usersApi.listComments(memberId, {
          limit: 20,
          ...(append && current.nextCursor ? { cursor: current.nextCursor } : {}),
          // Page-based fallback only when the API gave hasMore
          // without a cursor.
          ...(append && !current.nextCursor ? { page: current.page + 1 } : {}),
        });
        if (commentsSeqRef.current !== seq) return; // superseded / profile changed
        const seen = new Set(append ? current.items.map((c) => c.id) : []);
        const items = [
          ...(append ? current.items : []),
          ...result.items.filter((c) => !seen.has(c.id)),
        ];
        commentsRef.current = {
          userId: memberId,
          items,
          nextCursor: result.nextCursor,
          hasMore: result.hasMore,
          page: append ? current.page + 1 : 1,
          loaded: true,
          busy: false,
        };
        setCommentsView({
          items,
          hasMore: result.hasMore,
          isLoading: false,
          isLoadingMore: false,
          error: null,
          loadMoreError: null,
          loaded: true,
        });
      } catch (err) {
        if (commentsSeqRef.current !== seq) return;
        commentsRef.current = { ...commentsRef.current, busy: false };
        setCommentsView((v) => ({
          ...v,
          isLoading: false,
          isLoadingMore: false,
          ...(append ? { loadMoreError: err } : { error: err }),
        }));
      }
    },
    [memberId]
  );

  // Reset + first page when the profile changes / tab first opens.
  useEffect(() => {
    if (!memberId) return;
    if (commentsRef.current.userId !== memberId) {
      commentsSeqRef.current += 1;
      commentsRef.current = {
        userId: memberId,
        items: [],
        nextCursor: null,
        hasMore: false,
        page: 0,
        loaded: false,
        busy: false,
      };
      setCommentsView({
        items: [],
        hasMore: false,
        isLoading: false,
        isLoadingMore: false,
        error: null,
        loadMoreError: null,
        loaded: false,
      });
    }
    if (activeTab === 'comments' && !commentsRef.current.loaded) {
      loadProfileComments(false);
    }
  }, [memberId, activeTab, loadProfileComments]);

  const memberComments = commentsView.items;

  /* ----- Infinite scroll for the posts and comments tabs ----- */
  const postsSentinelRef = useRef(null);
  const commentsSentinelRef = useRef(null);
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        if (activeTab === 'posts' && postsBelongToMember && !loadMorePostsError) {
          loadMoreFeed('profile').catch(() => {});
        } else if (activeTab === 'comments' && !commentsView.loadMoreError) {
          loadProfileComments(true);
        }
      },
      { rootMargin: '600px 0px' }
    );
    const node =
      activeTab === 'posts'
        ? postsSentinelRef.current
        : activeTab === 'comments'
          ? commentsSentinelRef.current
          : null;
    if (node) observer.observe(node);
    return () => observer.disconnect();
  }, [
    activeTab,
    postsBelongToMember,
    loadMorePostsError,
    loadMoreFeed,
    loadProfileComments,
    commentsView.loadMoreError,
    commentsView.items.length,
    commentsView.hasMore,
    memberPosts.length,
    postsHasMore,
    isLoadingPosts,
    isLoadingMorePosts,
  ]);

  const memberReviews = reviewsList.view.items;
  const memberShelves = shelvesList.view.items;

  const totalReactionsReceived = useMemo(
    () => memberPosts.reduce((sum, p) => sum + getReactionTotal(p.reactions), 0),
    [memberPosts]
  );

  if (isLoading && !member) return <LoadingState rows={2} />;
  if (error && !member && error.status !== 404) {
    return <ErrorState error={error} onRetry={retryProfile} />;
  }
  if (!member) {
    // Non-admins are being redirected to /feed by the effect above.
    if (username && !isOwn && !isAdminViewer) return <LoadingState rows={2} />;
    return (
      <EmptyState
        title={isBangla ? 'সদস্যকে খুঁজে পাওয়া যায়নি' : 'Member not found'}
        description={
          isBangla
            ? 'ইউজারনেমটি সঠিক কি না যাচাই করুন অথবা সদস্য ডিরেক্টরি দেখুন।'
            : 'Please check the username or browse the member directory.'
        }
        action={
          <Link to={ROUTES.MEMBERS}>
            <Button variant="primary" size="sm">
              {isBangla ? 'সদস্য ডিরেক্টরি' : 'Member Directory'}
            </Button>
          </Link>
        }
      />
    );
  }

  const interestLabels = member.interests
    .map((id) => READING_INTERESTS.find((item) => item.id === id))
    .filter(Boolean);
  const genreLabels = member.favoriteGenres
    .map((id) => BOOK_GENRES.find((item) => item.id === id))
    .filter(Boolean);

  const profileUrl = `${window.location.origin}/members/${member.username}`;
  const ogDescription =
    member.bio ||
    (isBangla
      ? `${member.fullName} — পাঠশালা CBS-এর সদস্য।`
      : `${member.fullName} — member of Pathshala CBS.`);
  const ogImage = member.coverUrl || member.avatarUrl || '';

  const handleCopyProfileLink = async () => {
    try {
      await navigator.clipboard.writeText(profileUrl);
      toast.success(isBangla ? 'প্রোফাইলের লিংক কপি হয়েছে!' : 'Profile link copied!');
    } catch {
      toast.info(profileUrl);
    }
  };
  const handleShareProfile = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: `${member.fullName} (@${member.username}) — Pathshala CBS`,
          text: ogDescription,
          url: profileUrl,
        });
        return;
      } catch (err) {
        if (err?.name === 'AbortError') return;
      }
    }
    handleCopyProfileLink();
  };

  // Presence only when the payload carries it and privacy allows;
  // a live socket update for this member wins over the payload.
  const showOnline = member.privacy?.showOnlineStatus !== false;
  const showLastSeen = member.privacy?.showLastSeen !== false;
  const livePresence = livePresenceById[String(member.id)];
  const memberOnline =
    typeof member.online === 'boolean'
      ? livePresence
        ? livePresence.online
        : member.online
      : undefined;
  const memberLastSeen = livePresence?.lastSeen || member.lastSeen;
  const presenceText =
    (typeof memberOnline === 'boolean' && showOnline) ||
    (memberLastSeen && showLastSeen && typeof member.online === 'boolean')
      ? presenceLabel(
          {
            online: showOnline ? memberOnline : false,
            lastSeen: showLastSeen ? memberLastSeen : null,
          },
          isBangla
        )
      : '';

  const followersCount = member.followersCount ?? member.stats?.followersCount ?? null;
  const followingCount = member.followingCount ?? member.stats?.followingCount ?? null;

  const openFollowList = async (kind) => {
    const seq = (followListSeqRef.current += 1);
    setFollowList({ kind, items: [], hasMore: false, nextCursor: null, page: 1, isLoading: true, isLoadingMore: false, error: null });
    try {
      const api = kind === 'followers' ? usersApi.listFollowers : usersApi.listFollowing;
      const result = await api(member.id, { limit: 30 });
      if (followListSeqRef.current !== seq) return;
      setFollowList({ kind, items: result.items, hasMore: result.hasMore, nextCursor: result.nextCursor, page: result.page || 1, isLoading: false, isLoadingMore: false, error: null });
    } catch (err) {
      if (followListSeqRef.current !== seq) return;
      setFollowList((v) => (v ? { ...v, isLoading: false, error: err } : v));
    }
  };
  const loadMoreFollowList = async () => {
    if (!followList || followList.isLoadingMore || !followList.hasMore) return;
    const { kind } = followList;
    const seq = followListSeqRef.current;
    setFollowList((v) => ({ ...v, isLoadingMore: true }));
    try {
      const api = kind === 'followers' ? usersApi.listFollowers : usersApi.listFollowing;
      const result = await api(member.id, {
        limit: 30,
        ...(followList.nextCursor ? { cursor: followList.nextCursor } : { page: followList.page + 1 }),
      });
      if (followListSeqRef.current !== seq) return;
      setFollowList((v) => {
        if (!v || v.kind !== kind) return v;
        const seen = new Set(v.items.map((u) => u.id));
        return {
          ...v,
          items: [...v.items, ...result.items.filter((u) => !seen.has(u.id))],
          hasMore: result.hasMore,
          nextCursor: result.nextCursor,
          page: result.page || v.page + 1,
          isLoadingMore: false,
        };
      });
    } catch (err) {
      if (followListSeqRef.current !== seq) return;
      setFollowList((v) => (v ? { ...v, isLoadingMore: false } : v));
      toast.error(err?.message || (isBangla ? 'লোড করা যায়নি।' : 'Could not load more.'));
    }
  };

  const handleToggleBlock = async () => {
    setIsBlocking(true);
    try {
      const blocked = await toggleBlock(member.username);
      setBlockConfirmOpen(false);
      toast.success(
        blocked
          ? isBangla
            ? 'সদস্যকে ব্লক করা হয়েছে।'
            : 'Member blocked.'
          : isBangla
            ? 'ব্লক সরানো হয়েছে।'
            : 'Member unblocked.'
      );
    } catch (err) {
      toast.error(err?.message || 'Failed.');
    } finally {
      setIsBlocking(false);
    }
  };

  const handleDeleteReview = async () => {
    if (!reviewToDelete) return;
    setIsDeletingReview(true);
    try {
      await deleteBookReview(reviewToDelete.id);
      reviewsList.removeItem(reviewToDelete.id);
      setReviewToDelete(null);
      toast.success(isBangla ? 'রিভিউটি মুছে ফেলা হয়েছে।' : 'Review deleted.');
    } catch (err) {
      toast.error(err?.message || (isBangla ? 'রিভিউ মোছা যায়নি।' : 'Could not delete review.'));
    } finally {
      setIsDeletingReview(false);
    }
  };

  return (
    <>
      <Helmet>
        <title>
          {member.fullName} (@{member.username}) — {isBangla ? 'পাঠশালা CBS' : 'Pathshala CBS'}
        </title>
        <meta name="description" content={ogDescription} />
        <link rel="canonical" href={profileUrl} />
        <meta property="og:type" content="profile" />
        <meta property="og:title" content={`${member.fullName} (@${member.username}) — Pathshala CBS`} />
        <meta property="og:description" content={ogDescription} />
        <meta property="og:url" content={profileUrl} />
        {ogImage && <meta property="og:image" content={ogImage} />}
        <meta name="twitter:card" content={ogImage ? 'summary_large_image' : 'summary'} />
        <meta name="twitter:title" content={`${member.fullName} (@${member.username}) — Pathshala CBS`} />
        <meta name="twitter:description" content={ogDescription} />
        {ogImage && <meta name="twitter:image" content={ogImage} />}
      </Helmet>

      <div className="space-y-5">
        {/* Profile Hero Card */}
        <Card className="overflow-hidden">
          <div className="h-36 sm:h-48 w-full relative bg-gradient-to-r from-primary via-secondary to-primary">
            {member.coverUrl && (
              <button
                type="button"
                className="block w-full h-full cursor-zoom-in"
                aria-label={isBangla ? 'কভার ছবি বড় করে দেখুন' : 'View cover photo'}
                onClick={() => setLightbox({ url: member.coverUrl, alt: `${member.fullName} cover` })}
              >
                <img
                  src={member.coverUrl}
                  alt={`${member.fullName} cover`}
                  className="w-full h-full object-cover"
                />
              </button>
            )}
          </div>

          <div className="px-5 sm:px-6 pb-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-10 sm:-mt-12 relative z-10">
              <div className="flex items-end gap-4">
                {member.avatarUrl ? (
                  <button
                    type="button"
                    className="cursor-zoom-in rounded-full shrink-0"
                    aria-label={isBangla ? 'প্রোফাইল ছবি বড় করে দেখুন' : 'View profile photo'}
                    onClick={() => setLightbox({ url: member.avatarUrl, alt: member.fullName })}
                  >
                    <Avatar
                      src={member.avatarUrl}
                      name={member.fullName}
                      size="xl"
                      online={typeof memberOnline === 'boolean' && showOnline ? memberOnline : undefined}
                      className="ring-4 ring-surface rounded-full"
                    />
                  </button>
                ) : (
                  <Avatar
                    src={member.avatarUrl}
                    name={member.fullName}
                    size="xl"
                    online={typeof memberOnline === 'boolean' && showOnline ? memberOnline : undefined}
                    className="ring-4 ring-surface rounded-full"
                  />
                )}
                <div className="pb-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-xl sm:text-2xl font-bold text-ink">{member.fullName}</h1>
                    {member.roleLabel && <Badge tone="accent">{member.roleLabel}</Badge>}
                    {!isOwn && member.followsMe && !isFollowing && (
                      <Badge tone="success">
                        {isBangla ? 'আপনাকে ফলো করেন' : 'Follows you'}
                      </Badge>
                    )}
                    {!isOwn && member.followsMe && isFollowing && (
                      <Badge tone="success">{isBangla ? 'বন্ধু 🤝' : 'Friends 🤝'}</Badge>
                    )}
                  </div>
                  <p className="text-sm text-ink-muted">@{member.username}</p>
                  {presenceText && (
                    <p className="text-xs text-ink-muted inline-flex items-center gap-1.5 mt-0.5">
                      <span
                        aria-hidden="true"
                        className={cn(
                          'h-2 w-2 rounded-full',
                          memberOnline && showOnline ? 'bg-success' : 'bg-slate-400'
                        )}
                      />
                      {presenceText}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={handleShareProfile}
                  aria-label={isBangla ? 'প্রোফাইল শেয়ার করুন' : 'Share profile'}
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>{isBangla ? 'শেয়ার' : 'Share'}</span>
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={handleCopyProfileLink}
                  aria-label={isBangla ? 'প্রোফাইলের লিংক কপি করুন' : 'Copy profile link'}
                  title={isBangla ? 'লিংক কপি করুন' : 'Copy link'}
                >
                  <Copy className="h-4 w-4 text-ink-muted" />
                </Button>
                {isOwn ? (
                  <Link to={ROUTES.EDIT_PROFILE}>
                    <Button variant="primary" size="sm">
                      <Pencil className="h-3.5 w-3.5" />
                      <span>{isBangla ? 'প্রোফাইল সম্পাদনা' : 'Edit Profile'}</span>
                    </Button>
                  </Link>
                ) : (
                  <>
                    <FollowButton member={member} disabled={isBlocked} />

                    {member.privacy?.allowMessages !== false && !isBlocked && (
                      isFollowing && member.followsMe ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={async () => {
                            try {
                              const conversation =
                                await startDirectConversation(member.id);
                              navigate(
                                `${ROUTES.MESSAGES}?conversation=${conversation.id}`
                              );
                            } catch (err) {
                              toast.error(
                                isFollowBackRequired(err)
                                  ? followBackRequiredText(isBangla)
                                  : err?.message ||
                                      'Could not start conversation.'
                              );
                            }
                          }}
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          <span>{isBangla ? 'বার্তা' : 'Message'}</span>
                        </Button>
                      ) : isFollowing ? (
                        <span
                          title={
                            isBangla
                              ? 'ব্যক্তিগত চ্যাট শুধু পারস্পরিক follow থাকলেই চালু হয়। তিনি follow back করলেই এখান থেকে message করতে পারবেন।'
                              : 'Private chat needs a mutual follow. Once they follow you back, you can message from here.'
                          }
                        >
                          <Button variant="outline" size="sm" disabled>
                            <Lock className="h-3.5 w-3.5" />
                            <span>
                              {isBangla
                                ? 'Follow back পেলে message করতে পারবেন'
                                : 'You can message after follow back'}
                            </span>
                          </Button>
                        </span>
                      ) : (
                        <Button
                          variant="outline"
                          size="sm"
                          title={
                            isBangla
                              ? 'ব্যক্তিগত চ্যাট শুধু পারস্পরিক follow থাকলেই চালু হয়।'
                              : 'Private chat needs a mutual follow.'
                          }
                          onClick={async () => {
                            try {
                              const result = await toggleFollow(member.username);
                              if (result?.mutual) {
                                toast.success(
                                  isBangla
                                    ? `🎉 ${member.fullName} এখন আপনার বন্ধু! Messenger-এ চ্যাট খুলে গেছে।`
                                    : `🎉 You and ${member.fullName} are now friends! Messenger chat is open.`
                                );
                                navigate(
                                  result.conversationId
                                    ? `${ROUTES.MESSAGES}?conversation=${result.conversationId}`
                                    : ROUTES.MESSAGES
                                );
                              } else if (result?.following) {
                                toast.info(followBackRequiredText(isBangla));
                              }
                            } catch (err) {
                              toast.error(err?.message || 'Failed.');
                            }
                          }}
                        >
                          <MessageSquare className="h-3.5 w-3.5" />
                          <span>
                            {member.followsMe
                              ? isBangla
                                ? 'Message করতে follow back করুন'
                                : 'Follow back to message'
                              : isBangla
                                ? 'Message করতে follow করুন'
                                : 'Follow to message'}
                          </span>
                        </Button>
                      )
                    )}

                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={isBangla ? 'রিপোর্ট করুন' : 'Report member'}
                      title={isBangla ? 'রিপোর্ট করুন' : 'Report member'}
                      onClick={() => setReportOpen(true)}
                    >
                      <Flag className="h-4 w-4 text-warning" />
                    </Button>

                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={isBlocked ? 'Unblock member' : 'Block member'}
                      title={
                        isBlocked
                          ? isBangla
                            ? 'আনব্লক করুন'
                            : 'Unblock member'
                          : isBangla
                            ? 'ব্লক করুন'
                            : 'Block member'
                      }
                      onClick={() => (isBlocked ? handleToggleBlock() : setBlockConfirmOpen(true))}
                    >
                      <Ban className={cn('h-4 w-4', isBlocked ? 'text-danger' : 'text-ink-muted')} />
                    </Button>
                  </>
                )}
              </div>
            </div>

            {member.bio && (
              <p className="text-sm text-ink mt-4 max-w-2xl leading-relaxed">{member.bio}</p>
            )}

            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-ink-muted mt-3">
              {member.privacy?.showLocation && member.location && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-3.5 w-3.5" />
                  {member.location}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <Calendar className="h-3.5 w-3.5" />
                {isBangla ? 'যোগ দিয়েছেন: ' : 'Joined '}
                {formatRelativeDate(member.joinedAt, lang)}
              </span>
            </div>

            {/* Stats row */}
            <div className="grid grid-cols-3 sm:grid-cols-5 gap-3 max-w-xl mt-5 pt-4 border-t border-line">
              <div>
                <p className="text-lg font-bold text-ink">{member.stats?.postsCount ?? memberPosts.length}</p>
                <p className="text-xs text-ink-muted">{isBangla ? 'মোট পোস্ট' : 'Posts'}</p>
              </div>
              <button
                type="button"
                onClick={() => openFollowList('followers')}
                className="text-left cursor-pointer rounded-lg hover:bg-surface-muted -m-1 p-1 transition-colors"
                aria-label={isBangla ? 'ফলোয়ারদের তালিকা দেখুন' : 'View followers'}
              >
                <p className="text-lg font-bold text-ink">{followersCount ?? '—'}</p>
                <p className="text-xs text-ink-muted">{isBangla ? 'ফলোয়ার' : 'Followers'}</p>
              </button>
              <button
                type="button"
                onClick={() => openFollowList('following')}
                className="text-left cursor-pointer rounded-lg hover:bg-surface-muted -m-1 p-1 transition-colors"
                aria-label={isBangla ? 'ফলো করা সদস্যদের তালিকা দেখুন' : 'View following'}
              >
                <p className="text-lg font-bold text-ink">{followingCount ?? '—'}</p>
                <p className="text-xs text-ink-muted">{isBangla ? 'ফলো করছেন' : 'Following'}</p>
              </button>
              <div>
                <p className="text-lg font-bold text-ink">{member.stats?.commentsCount ?? memberComments.length}</p>
                <p className="text-xs text-ink-muted">{isBangla ? 'মোট মন্তব্য' : 'Comments'}</p>
              </div>
              <div>
                <p className="text-lg font-bold text-ink">{member.stats?.reactionsReceived ?? totalReactionsReceived}</p>
                <p className="text-xs text-ink-muted">
                  {isBangla ? 'প্রাপ্ত রিঅ্যাকশন' : 'Reactions Received'}
                </p>
              </div>
            </div>
          </div>
        </Card>

        {error && error.status !== 404 && (
          <Card className="p-4 flex flex-wrap items-center justify-between gap-3 text-sm text-ink">
            <span>
              {isBangla
                ? 'সর্বশেষ তথ্য লোড করা যায়নি — আগের তথ্যই দেখানো হচ্ছে।'
                : 'Could not refresh this profile — showing the last loaded data.'}
            </span>
            <Button variant="outline" size="sm" onClick={retryProfile} isLoading={isLoading}>
              {isBangla ? 'আবার চেষ্টা করুন' : 'Retry'}
            </Button>
          </Card>
        )}

        {isOwn && (
          <div className="grid grid-cols-3 gap-3">
            <Link to={ROUTES.SAVED_POSTS} className="block">
              <Card className="p-4 h-full hover:bg-surface-muted transition-colors">
                <Bookmark className="h-5 w-5 text-secondary" />
                <p className="text-sm font-semibold text-ink mt-2">
                  {isBangla ? 'সংরক্ষিত পোস্ট' : 'Saved Posts'}
                </p>
                <p className="text-xs text-ink-muted">
                  {savedCount} {isBangla ? 'টি সংরক্ষিত' : 'saved'}
                </p>
              </Card>
            </Link>
            <Link to={ROUTES.CREATE_POST} className="block">
              <Card className="p-4 h-full hover:bg-surface-muted transition-colors">
                <FileText className="h-5 w-5 text-secondary" />
                <p className="text-sm font-semibold text-ink mt-2">
                  {isBangla ? 'আমার ড্রাফট' : 'My Drafts'}
                </p>
                <p className="text-xs text-ink-muted">
                  {draftsCount} {isBangla ? 'টি ড্রাফট' : 'drafts'}
                </p>
              </Card>
            </Link>
            <Link to={ROUTES.SETTINGS} className="block">
              <Card className="p-4 h-full hover:bg-surface-muted transition-colors">
                <Settings className="h-5 w-5 text-secondary" />
                <p className="text-sm font-semibold text-ink mt-2">
                  {isBangla ? 'সেটিংস' : 'Settings'}
                </p>
                <p className="text-xs text-ink-muted">
                  {isBangla ? 'অ্যাকাউন্ট ও প্রাইভেসি' : 'Account & privacy'}
                </p>
              </Card>
            </Link>
          </div>
        )}

        {isBlocked && !isOwn && (
          <Card className="p-4 border-danger/35 bg-danger/10 text-sm text-ink">
            {isBangla
              ? 'আপনি এই সদস্যকে ব্লক করেছেন। আনব্লক করতে উপরের ব্লক আইকনে ক্লিক করুন।'
              : 'You have blocked this member. Click the block icon above to unblock.'}
          </Card>
        )}

        {/* Profile Tabs */}
        <div
          className="flex items-center gap-2 overflow-x-auto pb-1"
          role="tablist"
          aria-label="Profile sections"
        >
          {PROFILE_TABS.map((tab) => {
            const active = activeTab === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.key)}
                className={cn(
                  'px-4 py-2 rounded-xl text-sm font-medium border whitespace-nowrap transition-colors cursor-pointer shrink-0',
                  active
                    ? 'bg-primary text-white border-primary shadow-sm'
                    : 'bg-surface text-ink-muted border-line hover:text-ink hover:bg-surface-muted'
                )}
              >
                {isBangla ? tab.bn : tab.en}
              </button>
            );
          })}
        </div>

        {/* Tab Panels */}
        {activeTab === 'posts' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2 overflow-x-auto pb-1" role="group" aria-label={isBangla ? 'পোস্টের ধরন' : 'Post type filter'}>
              <button
                type="button"
                onClick={() => setPostTypeFilter('')}
                aria-pressed={!postTypeFilter}
                className={cn(
                  'px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap cursor-pointer shrink-0 transition-colors',
                  !postTypeFilter
                    ? 'bg-secondary text-white border-secondary'
                    : 'bg-surface text-ink-muted border-line hover:text-ink'
                )}
              >
                {isBangla ? 'সব পোস্ট' : 'All posts'}
              </button>
              {POST_TYPE_FILTERS.map((type) => (
                <button
                  key={type}
                  type="button"
                  onClick={() => setPostTypeFilter(type)}
                  aria-pressed={postTypeFilter === type}
                  className={cn(
                    'px-3 py-1.5 rounded-full text-xs font-semibold border whitespace-nowrap cursor-pointer shrink-0 transition-colors',
                    postTypeFilter === type
                      ? 'bg-secondary text-white border-secondary'
                      : 'bg-surface text-ink-muted border-line hover:text-ink'
                  )}
                >
                  {isBangla ? POST_TYPE_LABELS[type].bn : POST_TYPE_LABELS[type].en}
                </button>
              ))}
            </div>
            {(isLoadingPosts || !postsBelongToMember) &&
            memberPosts.length === 0 &&
            !postsError ? (
              <>
                <PostCardSkeleton />
                <PostCardSkeleton />
              </>
            ) : postsError && memberPosts.length === 0 ? (
              <ErrorState
                error={postsError}
                onRetry={() =>
                  memberId && loadFeed(profilePostsParams, { slice: 'profile' }).catch(() => {})
                }
              />
            ) : memberPosts.length === 0 ? (
              <EmptyState
                title={
                  postTypeFilter
                    ? isBangla
                      ? 'এই ধরনের কোনো পোস্ট নেই'
                      : 'No posts of this type'
                    : isBangla
                      ? 'এখনো কোনো পোস্ট নেই'
                      : 'No posts yet'
                }
                description={
                  postTypeFilter
                    ? isBangla
                      ? 'অন্য ধরন বেছে দেখুন অথবা সব পোস্ট দেখুন।'
                      : 'Try another type, or view all posts.'
                    : isBangla
                      ? 'এই সদস্য এখনো কোনো পাবলিক পোস্ট প্রকাশ করেননি।'
                      : 'This member has not published any public posts yet.'
                }
                action={
                  postTypeFilter ? (
                    <Button variant="outline" size="sm" onClick={() => setPostTypeFilter('')}>
                      {isBangla ? 'সব পোস্ট দেখুন' : 'View all posts'}
                    </Button>
                  ) : isOwn ? (
                    <Link to={ROUTES.CREATE_POST}>
                      <Button variant="primary" size="sm">
                        {isBangla ? 'প্রথম পোস্ট লিখুন' : 'Write your first post'}
                      </Button>
                    </Link>
                  ) : null
                }
              />
            ) : (
              <>
                {memberPosts.map((post) => (
                  <PostCard key={post.id} post={post} />
                ))}
                {/* Infinite-scroll sentinel + fallbacks */}
                <div ref={postsSentinelRef} aria-hidden="true" className="h-1" />
                {isLoadingMorePosts && <PostCardSkeleton />}
                {loadMorePostsError && !isLoadingMorePosts && (
                  <div className="flex justify-center pt-1">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => loadMoreFeed('profile').catch(() => {})}
                    >
                      {isBangla
                        ? 'আরও পোস্ট লোড করা যায়নি — আবার চেষ্টা করুন'
                        : 'Could not load more — retry'}
                    </Button>
                  </div>
                )}
                {!postsHasMore && postsBelongToMember && !isLoadingPosts && (
                  <p className="text-center text-xs text-ink-muted py-2">
                    {isBangla ? 'সব পোস্ট দেখা শেষ।' : 'You are all caught up.'}
                  </p>
                )}
              </>
            )}
          </div>
        )}

        {activeTab === 'comments' && (
          <div className="space-y-3">
            {commentsView.isLoading && memberComments.length === 0 ? (
              <LoadingState rows={2} />
            ) : commentsView.error && memberComments.length === 0 ? (
              <ErrorState error={commentsView.error} onRetry={() => loadProfileComments(false)} />
            ) : memberComments.length === 0 ? (
              <EmptyState title={isBangla ? 'এখনো কোনো মন্তব্য নেই' : 'No comments yet'} />
            ) : (
              memberComments.map((item) => (
                <Card key={item.id} className="p-4 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-ink-muted">
                    <span>
                      {item.postAuthor?.fullName ? (
                        <>
                          {isBangla ? 'পোস্ট: ' : 'On post by '}
                          <strong className="text-ink">{item.postAuthor.fullName}</strong>
                        </>
                      ) : item.parentCommentId ? (
                        isBangla ? 'উত্তর' : 'Reply'
                      ) : (
                        isBangla ? 'মন্তব্য' : 'Comment'
                      )}
                    </span>
                    <span>{formatRelativeDate(item.createdAt, lang)}</span>
                  </div>
                  {item.postContent && (
                    <p className="text-xs text-ink-muted line-clamp-2 border-l-2 border-line pl-2">
                      {item.postContent}
                    </p>
                  )}
                  <p className="text-sm text-ink leading-relaxed">{item.content}</p>
                  {item.postId && (
                    <Link
                      to={`/posts/${item.postId}`}
                      className="inline-block text-xs font-semibold text-secondary hover:underline pt-1"
                    >
                      {isBangla ? 'মূল আলোচনায় যান →' : 'View discussion →'}
                    </Link>
                  )}
                </Card>
              ))
            )}
            {/* Infinite-scroll sentinel + fallbacks */}
            <div ref={commentsSentinelRef} aria-hidden="true" className="h-1" />
            {commentsView.isLoadingMore && <LoadingState rows={1} />}
            {commentsView.loadMoreError && !commentsView.isLoadingMore && (
              <div className="flex justify-center pt-1">
                <Button variant="outline" size="sm" onClick={() => loadProfileComments(true)}>
                  {isBangla
                    ? 'আরও মন্তব্য লোড করা যায়নি — আবার চেষ্টা করুন'
                    : 'Could not load more — retry'}
                </Button>
              </div>
            )}
            {commentsView.loaded &&
              !commentsView.hasMore &&
              memberComments.length > 0 &&
              !commentsView.isLoading && (
                <p className="text-center text-xs text-ink-muted py-2">
                  {isBangla ? 'সব মন্তব্য দেখা শেষ।' : 'You are all caught up.'}
                </p>
              )}
          </div>
        )}

        {activeTab === 'reviews' && (
          <div className="space-y-3">
            {reviewsList.view.isLoading && memberReviews.length === 0 ? (
              <LoadingState rows={2} />
            ) : reviewsList.view.error && memberReviews.length === 0 ? (
              <ErrorState error={reviewsList.view.error} onRetry={reviewsList.retry} />
            ) : memberReviews.length === 0 ? (
              <EmptyState
                icon={BookOpen}
                title={isBangla ? 'এখনো কোনো বই পর্যালোচনা নেই' : 'No book reviews yet'}
                action={
                  isOwn && (
                    <Link to={ROUTES.BOOK_REVIEWS}>
                      <Button variant="primary" size="sm">
                        {isBangla ? 'নতুন রিভিউ লিখুন' : 'Write a Review'}
                      </Button>
                    </Link>
                  )
                }
              />
            ) : (
              memberReviews.map((rev) => {
                const genreMeta = BOOK_GENRES.find((g) => g.id === rev.genre);
                return (
                  <Card key={rev.id} className="p-5 flex flex-col sm:flex-row gap-5">
                    {rev.coverUrl && (
                      <button
                        type="button"
                        className="shrink-0 cursor-zoom-in"
                        aria-label={isBangla ? 'বইয়ের প্রচ্ছদ বড় করে দেখুন' : 'View book cover'}
                        onClick={() => setLightbox({ url: rev.coverUrl, alt: rev.bookTitle })}
                      >
                        <img
                          src={rev.coverUrl}
                          alt={rev.bookTitle}
                          loading="lazy"
                          className="w-full sm:w-28 h-40 sm:h-36 rounded-xl object-cover border border-line"
                        />
                      </button>
                    )}
                    <div className="flex-1 min-w-0 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 className="text-base font-bold text-ink">{rev.bookTitle}</h3>
                          <p className="text-xs text-ink-muted">{rev.author}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="inline-flex items-center gap-0.5 text-amber-500" aria-label={`${rev.rating}/5`}>
                            {Array.from({ length: 5 }).map((_, i) => (
                              <Star
                                key={i}
                                className={cn('h-4 w-4', i < rev.rating ? 'fill-current' : 'opacity-30')}
                              />
                            ))}
                          </div>
                          {isOwn && (
                            <Button
                              variant="ghost"
                              size="icon"
                              aria-label={isBangla ? 'রিভিউ মুছুন' : 'Delete review'}
                              title={isBangla ? 'রিভিউ মুছুন' : 'Delete review'}
                              onClick={() => setReviewToDelete(rev)}
                            >
                              <Trash2 className="h-4 w-4 text-danger" />
                            </Button>
                          )}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                        {(genreMeta || rev.genre) && (
                          <Badge tone="secondary">
                            {genreMeta ? (isBangla ? genreMeta.labelBn : genreMeta.labelEn) : rev.genre}
                          </Badge>
                        )}
                        {rev.createdAt && <span>{formatRelativeDate(rev.createdAt, lang)}</span>}
                      </div>
                      <p className="text-sm text-ink leading-relaxed">{rev.review}</p>
                      {rev.readingExperience && (
                        <p className="text-xs text-ink-muted italic border-l-2 border-accent pl-3">
                          {rev.readingExperience}
                        </p>
                      )}
                    </div>
                  </Card>
                );
              })
            )}
            {reviewsList.view.isLoadingMore && <LoadingState rows={1} />}
            {reviewsList.view.hasMore && !reviewsList.view.isLoadingMore && (
              <div className="flex justify-center pt-1">
                <Button variant="outline" size="sm" onClick={reviewsList.loadMore}>
                  {reviewsList.view.loadMoreError
                    ? isBangla
                      ? 'আরও রিভিউ লোড করা যায়নি — আবার চেষ্টা করুন'
                      : 'Could not load more — retry'
                    : isBangla
                      ? 'আরও রিভিউ দেখুন'
                      : 'Load more reviews'}
                </Button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'readingLists' && (
          <div>
            {(!isOwn && !member.privacy?.showReadingLists) ||
            shelvesList.view.error?.status === 403 ? (
              <EmptyState
                title={isBangla ? 'পাঠতালিকা প্রাইভেট রাখা হয়েছে' : 'Reading lists are private'}
              />
            ) : shelvesList.view.isLoading && memberShelves.length === 0 ? (
              <LoadingState rows={2} />
            ) : shelvesList.view.error && memberShelves.length === 0 ? (
              <ErrorState error={shelvesList.view.error} onRetry={shelvesList.retry} />
            ) : memberShelves.length === 0 ? (
              <EmptyState
                icon={BookOpen}
                title={isBangla ? 'পাঠতালিকা এখনো খালি' : 'Reading lists are empty'}
                action={
                  isOwn && (
                    <Link to={ROUTES.READING_LISTS}>
                      <Button variant="primary" size="sm">
                        {isBangla ? 'বই যোগ করুন' : 'Manage Reading Lists'}
                      </Button>
                    </Link>
                  )
                }
              />
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {memberShelves.map((item) => {
                  const meta = SHELF_LABELS[item.shelf] || SHELF_LABELS.reading;
                  return (
                    <Card key={item.id} className="p-4 space-y-1.5">
                      <Badge tone={meta.tone}>{isBangla ? meta.bn : meta.en}</Badge>
                      <h3 className="text-sm font-semibold text-ink pt-1">{item.title}</h3>
                      <p className="text-xs text-ink-muted">{item.author}</p>
                    </Card>
                  );
                })}
              </div>
            )}
            {shelvesList.view.isLoadingMore && <LoadingState rows={1} />}
            {shelvesList.view.hasMore && !shelvesList.view.isLoadingMore && (
              <div className="flex justify-center pt-3">
                <Button variant="outline" size="sm" onClick={shelvesList.loadMore}>
                  {shelvesList.view.loadMoreError
                    ? isBangla
                      ? 'আরও বই লোড করা যায়নি — আবার চেষ্টা করুন'
                      : 'Could not load more — retry'
                    : isBangla
                      ? 'আরও বই দেখুন'
                      : 'Load more books'}
                </Button>
              </div>
            )}
          </div>
        )}

        {activeTab === 'about' && (
          <Card className="p-6 space-y-5">
            {interestLabels.length === 0 && genreLabels.length === 0 && !member.bio ? (
              <EmptyState
                icon={BookOpen}
                title={isBangla ? 'বিস্তারিত এখনো যোগ করা হয়নি' : 'Nothing here yet'}
                description={
                  isOwn
                    ? isBangla
                      ? 'বায়ো, পাঠ্য আগ্রহ ও প্রিয় বইয়ের ধারা যোগ করলে সদস্যরা আপনাকে সহজে চিনতে পারবেন।'
                      : 'Add a bio, reading interests and favorite genres so members can get to know you.'
                    : isBangla
                      ? 'এই সদস্য এখনো বিস্তারিত তথ্য যোগ করেননি।'
                      : 'This member has not added any details yet.'
                }
                action={
                  isOwn && (
                    <Link to={ROUTES.EDIT_PROFILE}>
                      <Button variant="primary" size="sm">
                        <Pencil className="h-3.5 w-3.5" />
                        {isBangla ? 'প্রোফাইল সম্পূর্ণ করুন' : 'Complete your profile'}
                      </Button>
                    </Link>
                  )
                }
              />
            ) : (
              <>
                {member.bio && (
                  <div className="space-y-2">
                    <h2 className="text-sm font-semibold text-ink">{isBangla ? 'বায়ো' : 'Bio'}</h2>
                    <p className="text-sm text-ink leading-relaxed">{member.bio}</p>
                  </div>
                )}
                {interestLabels.length > 0 && (
                  <div className="space-y-2">
                    <h2 className="text-sm font-semibold text-ink">
                      {isBangla ? 'পাঠ্য আগ্রহ' : 'Reading Interests'}
                    </h2>
                    <div className="flex flex-wrap gap-2">
                      {interestLabels.map((item) => (
                        <Badge key={item.id} tone="primary">
                          {isBangla ? item.labelBn : item.labelEn}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
                {genreLabels.length > 0 && (
                  <div className="space-y-2">
                    <h2 className="text-sm font-semibold text-ink">
                      {isBangla ? 'প্রিয় বইয়ের ধারা' : 'Favorite Book Genres'}
                    </h2>
                    <div className="flex flex-wrap gap-2">
                      {genreLabels.map((item) => (
                        <Badge key={item.id} tone="secondary">
                          {isBangla ? item.labelBn : item.labelEn}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
                {isOwn && (interestLabels.length === 0 || genreLabels.length === 0 || !member.bio) && (
                  <Link to={ROUTES.EDIT_PROFILE} className="inline-block">
                    <Button variant="outline" size="sm">
                      <Pencil className="h-3.5 w-3.5" />
                      {isBangla ? 'বাকি তথ্য যোগ করুন' : 'Add the missing details'}
                    </Button>
                  </Link>
                )}
              </>
            )}
            <p className="text-xs text-ink-muted pt-3 border-t border-line">
              {isBangla
                ? 'সদস্যদের ব্যক্তিগত ইমেইল ঠিকানা কখনোই পাবলিক প্রোফাইলে প্রকাশ করা হয় না।'
                : 'Private email addresses are never shown on public member profiles.'}
            </p>
          </Card>
        )}
      </div>

      <ReportMemberModal
        open={reportOpen}
        member={member}
        isBangla={isBangla}
        onClose={() => setReportOpen(false)}
      />

      <ConfirmDialog
        open={blockConfirmOpen}
        title={isBangla ? `${member.fullName}-কে ব্লক করবেন?` : `Block ${member.fullName}?`}
        description={
          isBangla
            ? 'ব্লক করলে তিনি আপনাকে মেসেজ পাঠাতে বা ফলো করতে পারবেন না, এবং আপনাদের follow সম্পর্ক ছিন্ন হয়ে যাবে। পরে যেকোনো সময় আনব্লক করতে পারবেন।'
            : 'They will no longer be able to message or follow you, and your follow connection will be removed. You can unblock anytime.'
        }
        confirmLabel={isBangla ? 'ব্লক করুন' : 'Block'}
        isLoading={isBlocking}
        onConfirm={handleToggleBlock}
        onCancel={() => setBlockConfirmOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(reviewToDelete)}
        title={isBangla ? 'রিভিউটি মুছে ফেলবেন?' : 'Delete this review?'}
        description={
          reviewToDelete
            ? isBangla
              ? `“${reviewToDelete.bookTitle}” রিভিউটি স্থায়ীভাবে মুছে যাবে।`
              : `Your review of “${reviewToDelete.bookTitle}” will be permanently deleted.`
            : ''
        }
        confirmLabel={isBangla ? 'মুছে ফেলুন' : 'Delete'}
        isLoading={isDeletingReview}
        onConfirm={handleDeleteReview}
        onCancel={() => setReviewToDelete(null)}
      />

      {followList && (
        <div
          className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
          role="presentation"
          onClick={() => {
            followListSeqRef.current += 1;
            setFollowList(null);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={followList.kind === 'followers' ? 'Followers' : 'Following'}
            className="w-full max-w-md max-h-[80vh] flex flex-col rounded-2xl border border-line bg-surface shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-line">
              <h2 className="text-base font-semibold text-ink">
                {followList.kind === 'followers'
                  ? isBangla
                    ? 'ফলোয়ার'
                    : 'Followers'
                  : isBangla
                    ? 'ফলো করছেন'
                    : 'Following'}
              </h2>
              <Button
                variant="ghost"
                size="icon"
                aria-label={isBangla ? 'বন্ধ করুন' : 'Close'}
                onClick={() => {
                  followListSeqRef.current += 1;
                  setFollowList(null);
                }}
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <div className="overflow-y-auto px-3 py-2">
              {followList.isLoading ? (
                <LoadingState rows={2} />
              ) : followList.error ? (
                <ErrorState error={followList.error} onRetry={() => openFollowList(followList.kind)} />
              ) : followList.items.length === 0 ? (
                <EmptyState
                  title={
                    followList.kind === 'followers'
                      ? isBangla
                        ? 'এখনো কোনো ফলোয়ার নেই'
                        : 'No followers yet'
                      : isBangla
                        ? 'কাউকে ফলো করেন না'
                        : 'Not following anyone yet'
                  }
                />
              ) : (
                <ul className="divide-y divide-line">
                  {followList.items.map((user) => (
                    <li key={user.id} className="flex items-center gap-3 py-2.5 px-2">
                      <Link
                        to={`/members/${user.username}`}
                        onClick={() => setFollowList(null)}
                        className="flex items-center gap-3 min-w-0 flex-1"
                      >
                        <Avatar src={user.avatarUrl} name={user.fullName} size="md" />
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold text-ink truncate">
                            {user.fullName}
                          </span>
                          <span className="block text-xs text-ink-muted truncate">
                            @{user.username}
                          </span>
                        </span>
                      </Link>
                      {user.username !== currentUsername && (
                        <FollowButton member={user} />
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {followList.hasMore && !followList.isLoading && (
                <div className="flex justify-center py-3">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={loadMoreFollowList}
                    isLoading={followList.isLoadingMore}
                  >
                    {isBangla ? 'আরও দেখুন' : 'Load more'}
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {lightbox && (
        <div
          className="fixed inset-0 z-[70] bg-slate-950/85 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={lightbox.alt}
          onClick={() => setLightbox(null)}
        >
          <button
            type="button"
            autoFocus
            aria-label={isBangla ? 'বন্ধ করুন' : 'Close'}
            className="absolute top-4 right-4 inline-flex h-10 w-10 items-center justify-center rounded-full bg-surface/90 text-ink cursor-pointer"
            onClick={() => setLightbox(null)}
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={lightbox.url}
            alt={lightbox.alt}
            className="max-w-full max-h-[90vh] rounded-2xl object-contain shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          />
        </div>
      )}
    </>
  );
}

function ReportMemberModal({ open, member, isBangla, onClose }) {
  const [reason, setReason] = useState('spam');
  const [details, setDetails] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    setReason('spam');
    setDetails('');
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open || !member) return null;

  const submit = async () => {
    setIsSubmitting(true);
    try {
      await reportsApi.create({
        targetType: 'user',
        targetId: member.id,
        reason,
        details: details.trim(),
      });
      toast.success(
        isBangla
          ? 'রিপোর্টটি মডারেশন টিমের কাছে পাঠানো হয়েছে।'
          : 'Report sent to the moderation team.'
      );
      onClose?.();
    } catch (err) {
      toast.error(
        err?.status === 409
          ? isBangla
            ? 'আপনি ইতিমধ্যে এই সদস্যকে রিপোর্ট করেছেন।'
            : 'You already have an open report for this member.'
          : err?.message || (isBangla ? 'রিপোর্ট পাঠানো যায়নি।' : 'Report failed.')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      role="presentation"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isBangla ? 'সদস্যকে রিপোর্ট করুন' : 'Report member'}
        className="w-full max-w-md rounded-2xl border border-line bg-surface p-5 space-y-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-ink">
            {isBangla ? `${member.fullName}-কে রিপোর্ট করুন` : `Report ${member.fullName}`}
          </h2>
          <p className="text-sm text-ink-muted">
            {isBangla
              ? 'কারণটি বেছে নিন। রিপোর্টটি মডারেশন টিম পর্যালোচনা করবে; সদস্যটি জানতে পারবেন না কে রিপোর্ট করেছেন।'
              : 'Choose a reason. The moderation team will review it; the member will not know who reported them.'}
          </p>
        </div>
        <fieldset className="space-y-1.5">
          <legend className="text-sm font-medium text-ink pb-1">
            {isBangla ? 'কারণ' : 'Reason'}
          </legend>
          {REPORT_REASONS.map((item) => (
            <label
              key={item.key}
              className={cn(
                'flex items-center gap-2.5 rounded-xl border px-3 py-2 text-sm cursor-pointer transition-colors',
                reason === item.key
                  ? 'border-secondary bg-secondary/10 text-ink'
                  : 'border-line text-ink-muted hover:text-ink'
              )}
            >
              <input
                type="radio"
                name="report-reason"
                value={item.key}
                checked={reason === item.key}
                onChange={() => setReason(item.key)}
                className="h-4 w-4 accent-primary"
              />
              {isBangla ? item.bn : item.en}
            </label>
          ))}
        </fieldset>
        <div className="space-y-1">
          <label htmlFor="report-details" className="block text-sm font-medium text-ink">
            {isBangla ? 'বিস্তারিত (ঐচ্ছিক)' : 'Details (optional)'}
          </label>
          <textarea
            id="report-details"
            rows={3}
            maxLength={500}
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder={
              isBangla
                ? 'কী ঘটেছে সংক্ষেপে লিখুন…'
                : 'Briefly describe what happened…'
            }
            className="w-full p-3 rounded-xl border border-line bg-surface text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-secondary/25 focus:border-secondary resize-y"
          />
          <p className="text-right text-xs text-ink-muted">{details.length}/500</p>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={onClose} disabled={isSubmitting}>
            {isBangla ? 'বাতিল' : 'Cancel'}
          </Button>
          <Button variant="danger" size="sm" onClick={submit} isLoading={isSubmitting}>
            <Flag className="h-3.5 w-3.5" />
            {isBangla ? 'রিপোর্ট পাঠান' : 'Send report'}
          </Button>
        </div>
      </div>
    </div>
  );
}
