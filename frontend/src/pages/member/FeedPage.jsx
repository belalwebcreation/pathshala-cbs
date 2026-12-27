import { useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { Bookmark, PenSquare } from 'lucide-react';
import { PostComposer } from '@/components/posts/PostComposer';
import { PostCard } from '@/components/posts/PostCard';
import { Button } from '@/components/common/Button';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState, LoadingState } from '@/components/common/QueryState';
import { useFeedStore } from '@/store/useFeedStore';
import { useTranslation } from '@/hooks/useTranslation';
import { getReactionTotal } from '@/utils/reactions';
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

const PAGE_SIZE = 3;

export function FeedPage() {
  const { isBangla } = useTranslation();
  const posts = useFeedStore((s) => s.posts);
  const currentUser = useFeedStore((s) => s.currentUser);
  const bookmarkedCount = useFeedStore((s) => s.bookmarkedIds.length);
  const isLoading = useFeedStore((s) => s.isLoading);
  const error = useFeedStore((s) => s.error);
  const loadFeed = useFeedStore((s) => s.loadFeed);
  const loadSaved = useFeedStore((s) => s.loadSaved);

  const [activeTab, setActiveTab] = useState('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  useEffect(() => {
    const feed =
      activeTab === 'mine'
        ? 'mine'
        : activeTab === 'following'
          ? 'following'
          : activeTab === 'popular'
            ? 'popular'
            : 'all';
    loadFeed({ feed }).catch(() => {});
    loadSaved().catch(() => {});
  }, [activeTab, loadFeed, loadSaved]);

  const filteredPosts = useMemo(() => {
    let list = [...posts];

    switch (activeTab) {
      case 'discussion':
        list = list.filter((p) => p.postType === 'discussion');
        break;
      case 'review':
        list = list.filter((p) => p.postType === 'review' || p.category === 'book-reviews');
        break;
      case 'literature':
        list = list.filter((p) =>
          ['bangla-sahitya', 'english-literature', 'world-literature', 'poetry', 'novel', 'short-story'].includes(
            p.category
          )
        );
        break;
      case 'question':
        list = list.filter((p) => p.postType === 'question');
        break;
      case 'announcement':
        list = list.filter((p) => p.postType === 'announcement');
        break;
      case 'mine':
        list = list.filter((p) => p.author.id === currentUser?.id);
        break;
      case 'following':
        break; // server-side feed=following already applied
      default:
        break;
    }

    if (activeTab === 'popular') {
      list.sort((a, b) => getReactionTotal(b.reactions) - getReactionTotal(a.reactions));
    } else if (activeTab === 'latest') {
      list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    } else {
      list.sort((a, b) => {
        if (Boolean(a.isPinned) !== Boolean(b.isPinned)) return a.isPinned ? -1 : 1;
        return new Date(b.createdAt) - new Date(a.createdAt);
      });
    }

    return list;
  }, [posts, activeTab, currentUser?.id]);

  const visiblePosts = filteredPosts.slice(0, visibleCount);
  const hasMore = visibleCount < filteredPosts.length;

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'কমিউনিটি ফিড — পাঠশালা CBS' : 'Community Feed — Pathshala CBS'}
        </title>
      </Helmet>

      <div className="space-y-5">
        {/* Feed header & dev notice */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-ink">
              {isBangla ? 'কমিউনিটি ফিড' : 'Community Feed'}
            </h1>
            <p className="text-xs sm:text-sm text-ink-muted mt-0.5">
              {isBangla
                ? 'পাঠশালা CBS-এর সাম্প্রতিক আলোচনা, বই পর্যালোচনা ও ভাবনা।'
                : 'Latest discussions, reviews, and literary conversations.'}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link to={ROUTES.SAVED_POSTS}>
              <Button variant="outline" size="sm">
                <Bookmark className="h-3.5 w-3.5" />
                <span>
                  {isBangla ? `সংরক্ষিত (${bookmarkedCount})` : `Saved (${bookmarkedCount})`}
                </span>
              </Button>
            </Link>
          </div>
        </div>

        {/* Inline composer */}
        <PostComposer compact onPublished={() => setActiveTab('all')} />

        {/* Feed category tabs */}
        <div
          className="flex items-center gap-2 overflow-x-auto pb-1.5"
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
                onClick={() => {
                  setActiveTab(tab.key);
                  setVisibleCount(PAGE_SIZE);
                }}
                className={cn(
                  'px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium whitespace-nowrap border transition-colors cursor-pointer shrink-0',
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

        {/* Posts stream */}
        {isLoading && posts.length === 0 ? (
          <LoadingState />
        ) : error && posts.length === 0 ? (
          <ErrorState error={error} onRetry={() => loadFeed().catch(() => {})} />
        ) : visiblePosts.length === 0 ? (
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
          <div className="space-y-4">
            {visiblePosts.map((post) => (
              <PostCard key={post.id} post={post} />
            ))}

            {hasMore && (
              <div className="flex justify-center pt-2">
                <Button
                  variant="outline"
                  onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                >
                  {isBangla
                    ? `আরও পোস্ট দেখুন (${filteredPosts.length - visiblePosts.length}টি বাকি)`
                    : `Load more posts (${filteredPosts.length - visiblePosts.length} remaining)`}
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </>
  );
}
