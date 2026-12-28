import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  Ban,
  BookOpen,
  Calendar,
  Flag,
  MapPin,
  Lock,
  MessageSquare,
  Pencil,
  Star,
} from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Avatar } from '@/components/common/Avatar';
import { Button } from '@/components/common/Button';
import { FollowButton } from '@/components/common/FollowButton';
import { EmptyState } from '@/components/common/EmptyState';
import { PostCardSkeleton } from '@/components/common/Skeleton';
import { ErrorState, LoadingState } from '@/components/common/QueryState';
import { useMessagingStore } from '@/store/useMessagingStore';
import { reportsApi, usersApi } from '@/services/api';
import { PostCard } from '@/components/posts/PostCard';
import { useMemberStore } from '@/store/useMemberStore';
import { useFeedStore } from '@/store/useFeedStore';
import { useTranslation } from '@/hooks/useTranslation';
import { BOOK_GENRES, READING_INTERESTS } from '@/constants/onboarding';
import { ROUTES } from '@/constants/routes';
import { getReactionTotal } from '@/utils/reactions';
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

const SHELF_LABELS = {
  reading: { bn: 'পড়ছি', en: 'Currently Reading', tone: 'secondary' },
  want: { bn: 'পড়ব', en: 'Want to Read', tone: 'primary' },
  completed: { bn: 'সম্পন্ন', en: 'Completed', tone: 'success' },
  favorite: { bn: 'প্রিয় বই', en: 'Favorites', tone: 'accent' },
};

export function ProfilePage() {
  const { username } = useParams();
  const { isBangla, lang } = useTranslation();

  const currentUsername = useMemberStore((s) => s.currentUsername);
  const members = useMemberStore((s) => s.members);
  const followingUsernames = useMemberStore((s) => s.followingUsernames);
  const blockedUsernames = useMemberStore((s) => s.blockedUsernames);
  const bookReviews = useMemberStore((s) => s.bookReviews);
  const readingLists = useMemberStore((s) => s.readingLists);
  const toggleFollow = useMemberStore((s) => s.toggleFollow);
  const toggleBlock = useMemberStore((s) => s.toggleBlock);
  const loadProfile = useMemberStore((s) => s.loadProfile);
  const loadReviews = useMemberStore((s) => s.loadReviews);
  const loadReadingLists = useMemberStore((s) => s.loadReadingLists);
  const startDirectConversation = useMessagingStore((s) => s.startDirectConversation);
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
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [activeTab, setActiveTab] = useState('posts');

  const targetUsername = username || currentUsername;
  const member = members.find((m) => m.username === targetUsername);

  useEffect(() => {
    if (!targetUsername) return;
    setIsLoading(true);
    setError(null);
    loadProfile(targetUsername)
      .catch(setError)
      .finally(() => setIsLoading(false));
    loadReviews().catch(() => {});
    if (!username || username === currentUsername) {
      loadReadingLists().catch(() => {});
    }
  }, [targetUsername, username, currentUsername, loadProfile, loadReviews, loadReadingLists]);
  const isOwn = targetUsername === currentUsername;
  const isFollowing = followingUsernames.includes(targetUsername);
  const isBlocked = blockedUsernames.includes(targetUsername);

  const memberId = member?.id;
  useEffect(() => {
    if (memberId) loadFeed({ authorId: memberId }, { slice: 'profile' }).catch(() => {});
  }, [memberId, loadFeed]);

  const memberPosts = useMemo(
    () => posts.filter((p) => p.author.username === targetUsername),
    [posts, targetUsername]
  );

  // The slice may still hold the previous profile's page while this
  // one loads; only paginate/show-empty once it belongs to memberId.
  const postsBelongToMember =
    Boolean(memberId) &&
    profileLoadedQueryKey === JSON.stringify({ authorId: memberId });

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

  const memberReviews = useMemo(
    () => bookReviews.filter((r) => r.reviewerUsername === targetUsername),
    [bookReviews, targetUsername]
  );

  const memberShelves = useMemo(
    () => readingLists.filter((item) => item.ownerUsername === targetUsername),
    [readingLists, targetUsername]
  );

  const totalReactionsReceived = useMemo(
    () => memberPosts.reduce((sum, p) => sum + getReactionTotal(p.reactions), 0),
    [memberPosts]
  );

  if (isLoading && !member) return <LoadingState rows={2} />;
  if (error && !member && error.status !== 404) {
    return <ErrorState error={error} onRetry={() => window.location.reload()} />;
  }
  if (!member) {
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

  return (
    <>
      <Helmet>
        <title>
          {member.fullName} (@{member.username}) — {isBangla ? 'পাঠশালা CBS' : 'Pathshala CBS'}
        </title>
      </Helmet>

      <div className="space-y-5">
        {/* Profile Hero Card */}
        <Card className="overflow-hidden">
          <div className="h-36 sm:h-48 w-full relative bg-gradient-to-r from-primary via-secondary to-primary">
            {member.coverUrl && (
              <img
                src={member.coverUrl}
                alt={`${member.fullName} cover`}
                className="w-full h-full object-cover"
              />
            )}
          </div>

          <div className="px-5 sm:px-6 pb-6">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 -mt-10 sm:-mt-12 relative z-10">
              <div className="flex items-end gap-4">
                <Avatar
                  src={member.avatarUrl}
                  name={member.fullName}
                  size="xl"
                  className="ring-4 ring-surface rounded-full"
                />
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
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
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
                      onClick={async () => {
                        try {
                          await reportsApi.create({ targetType: 'user', targetId: member.id, reason: 'other' });
                          toast.success(
                            isBangla
                              ? 'রিপোর্টটি মডারেশন টিমের কাছে পাঠানো হয়েছে।'
                              : 'Report sent to the moderation team.'
                          );
                        } catch (err) {
                          toast.error(
                            err?.status === 409
                              ? isBangla
                                ? 'আপনি ইতিমধ্যে এই সদস্যকে রিপোর্ট করেছেন।'
                                : 'You already have an open report for this member.'
                              : err?.message || 'Report failed.'
                          );
                        }
                      }}
                    >
                      <Flag className="h-4 w-4 text-warning" />
                    </Button>

                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={isBlocked ? 'Unblock member' : 'Block member'}
                      onClick={async () => {
                        try {
                          const blocked = await toggleBlock(member.username);
                          toast.success(
                            blocked
                              ? isBangla
                                ? 'সদস্যকে ব্লক করা হয়েছে।'
                                : 'Member blocked.'
                              : isBangla
                                ? 'ব্লক সরানো হয়েছে।'
                                : 'Member unblocked.'
                          );
                        } catch (err) {
                          toast.error(err?.message || 'Failed.');
                        }
                      }}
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
            <div className="grid grid-cols-3 gap-3 max-w-md mt-5 pt-4 border-t border-line">
              <div>
                <p className="text-lg font-bold text-ink">{member.stats?.postsCount ?? memberPosts.length}</p>
                <p className="text-xs text-ink-muted">{isBangla ? 'মোট পোস্ট' : 'Posts'}</p>
              </div>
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
                  memberId && loadFeed({ authorId: memberId }, { slice: 'profile' }).catch(() => {})
                }
              />
            ) : memberPosts.length === 0 ? (
              <EmptyState
                title={isBangla ? 'এখনো কোনো পোস্ট নেই' : 'No posts yet'}
                description={
                  isBangla
                    ? 'এই সদস্য এখনো কোনো পাবলিক পোস্ট প্রকাশ করেননি।'
                    : 'This member has not published any public posts yet.'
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
            {memberReviews.length === 0 ? (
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
              memberReviews.map((rev) => (
                <Card key={rev.id} className="p-5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="text-base font-bold text-ink">{rev.bookTitle}</h3>
                      <p className="text-xs text-ink-muted">{rev.author}</p>
                    </div>
                    <div className="inline-flex items-center gap-0.5 text-amber-500">
                      {Array.from({ length: 5 }).map((_, i) => (
                        <Star
                          key={i}
                          className={cn('h-4 w-4', i < rev.rating ? 'fill-current' : 'opacity-30')}
                        />
                      ))}
                    </div>
                  </div>
                  <p className="text-sm text-ink leading-relaxed">{rev.review}</p>
                </Card>
              ))
            )}
          </div>
        )}

        {activeTab === 'readingLists' && (
          <div>
            {!isOwn && !member.privacy?.showReadingLists ? (
              <EmptyState
                title={isBangla ? 'পাঠতালিকা প্রাইভেট রাখা হয়েছে' : 'Reading lists are private'}
              />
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
          </div>
        )}

        {activeTab === 'about' && (
          <Card className="p-6 space-y-5">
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
            <div className="space-y-2">
              <h2 className="text-sm font-semibold text-ink">
                {isBangla ? 'প্রিয় বইয়ের ধারা' : 'Favorite Book Genres'}
              </h2>
              <div className="flex flex-wrap gap-2">
                {genreLabels.map((item) => (
                  <Badge key={item.id} tone="secondary">
                    {isBangla ? item.labelBn : item.labelEn}
                  </Badge>
                ))}
              </div>
            </div>
            <p className="text-xs text-ink-muted pt-3 border-t border-line">
              {isBangla
                ? 'সদস্যদের ব্যক্তিগত ইমেইল ঠিকানা কখনোই পাবলিক প্রোফাইলে প্রকাশ করা হয় না।'
                : 'Private email addresses are never shown on public member profiles.'}
            </p>
          </Card>
        )}
      </div>
    </>
  );
}
