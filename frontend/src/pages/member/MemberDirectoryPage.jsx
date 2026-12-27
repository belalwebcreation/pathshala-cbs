import { useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { Search, Sparkles, UserMinus, UserPlus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Avatar } from '@/components/common/Avatar';
import { Button } from '@/components/common/Button';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState, LoadingState } from '@/components/common/QueryState';
import { useMemberStore } from '@/store/useMemberStore';
import { useTranslation } from '@/hooks/useTranslation';
import { useDebounce } from '@/hooks/useDebounce';
import { BOOK_GENRES, READING_INTERESTS } from '@/constants/onboarding';

export function MemberDirectoryPage() {
  const { isBangla } = useTranslation();
  const currentUsername = useMemberStore((s) => s.currentUsername);
  const members = useMemberStore((s) => s.members);
  const followingUsernames = useMemberStore((s) => s.followingUsernames);
  const toggleFollow = useMemberStore((s) => s.toggleFollow);
  const loadMembers = useMemberStore((s) => s.loadMembers);
  const isLoading = useMemberStore((s) => s.isLoading);
  const error = useMemberStore((s) => s.error);

  const [query, setQuery] = useState('');
  const [interestFilter, setInterestFilter] = useState('');
  const [genreFilter, setGenreFilter] = useState('');
  const [sortBy, setSortBy] = useState('featured');

  const debouncedQuery = useDebounce(query, 250);

  useEffect(() => {
    loadMembers({
      q: debouncedQuery.trim(),
      interest: interestFilter,
      genre: genreFilter,
      sort: sortBy === 'recent' ? 'recent' : 'popular',
    }).catch(() => {});
  }, [debouncedQuery, interestFilter, genreFilter, sortBy, loadMembers]);

  const filteredMembers = useMemo(() => {
    const q = debouncedQuery.trim().toLowerCase();
    let list = members.filter((m) => {
      if (q && !m.fullName.toLowerCase().includes(q) && !m.username.toLowerCase().includes(q)) {
        return false;
      }
      if (interestFilter && !m.interests.includes(interestFilter)) return false;
      if (genreFilter && !m.favoriteGenres.includes(genreFilter)) return false;
      return true;
    });

    if (sortBy === 'recent') {
      list = [...list].sort((a, b) => new Date(b.joinedAt) - new Date(a.joinedAt));
    } else if (sortBy === 'featured') {
      list = [...list].sort((a, b) => (b.isFeatured ? 1 : 0) - (a.isFeatured ? 1 : 0));
    }
    return list;
  }, [members, debouncedQuery, interestFilter, genreFilter, sortBy]);

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'সদস্য ডিরেক্টরি — পাঠশালা CBS' : 'Member Directory — Pathshala CBS'}
        </title>
      </Helmet>

      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-ink">
              {isBangla ? 'সদস্য ডিরেক্টরি' : 'Member Directory'}
            </h1>
            <p className="text-sm text-ink-muted mt-0.5">
              {isBangla
                ? 'একই আগ্রহের পাঠক, রিভিউয়ার ও সাহিত্যপ্রেমীদের খুঁজে নিন।'
                : 'Discover readers, reviewers, and fellow literature enthusiasts.'}
            </p>
          </div>
          <Badge tone="neutral">
            {filteredMembers.length} {isBangla ? 'জন সদস্য' : 'members'}
          </Badge>
        </div>

        {/* Search & Filters */}
        <Card className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isBangla ? 'নাম বা ইউজারনেম খুঁজুন...' : 'Search name or username...'}
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-line bg-bg text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-secondary/30"
            />
          </div>

          <select
            value={interestFilter}
            onChange={(e) => setInterestFilter(e.target.value)}
            aria-label="Filter by interest"
            className="h-10 px-3 rounded-xl border border-line bg-bg text-sm text-ink"
          >
            <option value="">{isBangla ? 'সব পাঠ্য আগ্রহ' : 'All interests'}</option>
            {READING_INTERESTS.map((item) => (
              <option key={item.id} value={item.id}>
                {isBangla ? item.labelBn : item.labelEn}
              </option>
            ))}
          </select>

          <select
            value={genreFilter}
            onChange={(e) => setGenreFilter(e.target.value)}
            aria-label="Filter by genre"
            className="h-10 px-3 rounded-xl border border-line bg-bg text-sm text-ink"
          >
            <option value="">{isBangla ? 'সব বইয়ের ধারা' : 'All genres'}</option>
            {BOOK_GENRES.map((item) => (
              <option key={item.id} value={item.id}>
                {isBangla ? item.labelBn : item.labelEn}
              </option>
            ))}
          </select>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
            aria-label="Sort members"
            className="h-10 px-3 rounded-xl border border-line bg-bg text-sm text-ink"
          >
            <option value="featured">{isBangla ? 'নির্বাচিত অবদানকারী' : 'Featured contributors'}</option>
            <option value="recent">{isBangla ? 'সম্প্রতি যোগ দিয়েছেন' : 'Recently joined'}</option>
          </select>
        </Card>

        {isLoading && members.length === 0 ? (
          <LoadingState />
        ) : error && members.length === 0 ? (
          <ErrorState error={error} onRetry={() => loadMembers().catch(() => {})} />
        ) : filteredMembers.length === 0 ? (
          <EmptyState
            icon={Users}
            title={isBangla ? 'কোনো সদস্য পাওয়া যায়নি' : 'No matching members'}
            description={
              isBangla
                ? 'অন্য নাম বা ফিল্টার দিয়ে আবার চেষ্টা করুন।'
                : 'Try adjusting your search or filter selections.'
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredMembers.map((member) => {
              const isOwn = member.username === currentUsername;
              const isFollowing = followingUsernames.includes(member.username);
              return (
                <Card key={member.id} className="p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <Link to={`/members/${member.username}`} className="flex items-center gap-3 min-w-0">
                        <Avatar src={member.avatarUrl} name={member.fullName} size="lg" />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <h2 className="text-base font-semibold text-ink truncate hover:text-secondary">
                              {member.fullName}
                            </h2>
                            {member.isFeatured && (
                              <Sparkles className="h-3.5 w-3.5 text-accent shrink-0" />
                            )}
                          </div>
                          <p className="text-xs text-ink-muted truncate">@{member.username}</p>
                        </div>
                      </Link>
                      {member.roleLabel && <Badge tone="primary">{member.roleLabel}</Badge>}
                    </div>

                    <p className="text-sm text-ink-muted line-clamp-2 leading-relaxed">
                      {member.bio}
                    </p>

                    <div className="flex flex-wrap gap-1.5">
                      {member.interests.slice(0, 3).map((id) => {
                        const meta = READING_INTERESTS.find((item) => item.id === id);
                        if (!meta) return null;
                        return (
                          <Badge key={id} tone="neutral">
                            {isBangla ? meta.labelBn : meta.labelEn}
                          </Badge>
                        );
                      })}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-line">
                    <Link
                      to={`/members/${member.username}`}
                      className="text-xs font-semibold text-secondary hover:underline"
                    >
                      {isBangla ? 'প্রোফাইল দেখুন →' : 'View profile →'}
                    </Link>

                    {!isOwn && (
                      <Button
                        size="sm"
                        variant={isFollowing ? 'outline' : 'primary'}
                        onClick={async () => {
                          try {
                            const following = await toggleFollow(member.username);
                            toast.success(
                              following
                                ? isBangla
                                  ? 'ফলো করা হয়েছে।'
                                  : 'Followed.'
                                : isBangla
                                  ? 'আনফলো করা হয়েছে।'
                                  : 'Unfollowed.'
                            );
                          } catch (err) {
                            toast.error(err?.message || 'Failed.');
                          }
                        }}
                      >
                        {isFollowing ? (
                          <UserMinus className="h-3.5 w-3.5" />
                        ) : (
                          <UserPlus className="h-3.5 w-3.5" />
                        )}
                        <span>
                          {isFollowing
                            ? isBangla
                              ? 'অনুসরণ করছেন'
                              : 'Following'
                            : isBangla
                              ? 'ফলো'
                              : 'Follow'}
                        </span>
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
