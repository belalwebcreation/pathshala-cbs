import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import {
  HeartHandshake,
  MapPin,
  MessageCircle,
  Sparkles,
  UserPlus,
  UserCheck,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Avatar } from '@/components/common/Avatar';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { BOOK_GENRES, READING_INTERESTS } from '@/constants/onboarding';
import { usersApi } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { useMessagingStore } from '@/store/useMessagingStore';
import { useTranslation } from '@/hooks/useTranslation';
import { useDebounce } from '@/hooks/useDebounce';
import { followBackRequiredText, isFollowBackRequired } from '@/utils/followGate';
import { cn } from '@/utils/cn';
import { ROUTES } from '@/constants/routes';

const PAGE_SIZE = 12;

const TABS = [
  { key: 'recommended', labelBn: 'সুপারিশকৃত', labelEn: 'Recommended' },
  { key: 'follows_you', labelBn: 'আপনাকে follow করেন', labelEn: 'Follows You' },
  { key: 'matched', labelBn: 'পাঠসঙ্গী', labelEn: 'Matched Partners' },
];

const genreLabel = (id, isBangla) => {
  const meta = BOOK_GENRES.find((g) => g.id === id);
  return meta ? (isBangla ? meta.labelBn : meta.labelEn) : id;
};
const interestLabel = (id, isBangla) => {
  const meta = READING_INTERESTS.find((i) => i.id === id);
  return meta ? (isBangla ? meta.labelBn : meta.labelEn) : id;
};

/**
 * Client-side mirror of the tab/filter params. The backend is asked
 * to filter too; applying the same predicate to each incoming batch
 * keeps the tabs honest on a backend that ignores the params, and
 * filtering at load time (not render time) means a card never
 * vanishes mid-interaction after a follow/unfollow.
 */
function passesFilters(u, { tab, genre, interest, location }) {
  if (tab === 'follows_you' && !(u.followsMe && !u.isFollowing)) return false;
  if (tab === 'matched' && !u.isMutual) return false;
  if (
    genre &&
    !(u.favoriteGenres || []).includes(genre) &&
    !(u.sharedGenres || []).includes(genre)
  ) {
    return false;
  }
  if (
    interest &&
    !(u.interests || []).includes(interest) &&
    !(u.sharedInterests || []).includes(interest)
  ) {
    return false;
  }
  // Location may be privacy-stripped from the payload; only reject
  // when a visible location clearly does not match.
  if (
    location &&
    u.location &&
    u.privacy?.showLocation !== false &&
    !u.location.toLowerCase().includes(location.toLowerCase())
  ) {
    return false;
  }
  return true;
}

/** Human match reasons instead of a raw score. */
function matchReasons(u, isBangla, myLocation) {
  const reasons = [];
  const sharedGenres = (u.sharedGenres || []).map((id) => genreLabel(id, isBangla));
  const sharedInterests = (u.sharedInterests || []).map((id) =>
    interestLabel(id, isBangla)
  );
  const shared = [...new Set([...sharedGenres, ...sharedInterests])];
  const sharedBooks = [...new Set((u.sharedBooks || []).filter(Boolean))];
  if (sharedBooks.length > 0) {
    const shown = sharedBooks.slice(0, 3).join(', ');
    const extra = sharedBooks.length > 3 ? ` +${sharedBooks.length - 3}` : '';
    reasons.push(
      isBangla
        ? `একই বই পড়েছেন: ${shown}${extra}`
        : `You both read: ${shown}${extra}`
    );
  }
  if (shared.length > 0) {
    reasons.push(
      isBangla
        ? `দুজনেরই পছন্দ: ${shared.slice(0, 3).join(', ')}`
        : `You both like ${shared.slice(0, 3).join(', ')}`
    );
  }
  // Backend-provided reasons (strings, or slugs we can label).
  const backendReasons = [
    ...(Array.isArray(u.matchReasons) ? u.matchReasons : []),
    ...(u.matchReason ? [u.matchReason] : []),
  ];
  for (const reason of backendReasons) {
    if (typeof reason !== 'string' || !reason.trim()) continue;
    const labelled = BOOK_GENRES.some((g) => g.id === reason)
      ? genreLabel(reason, isBangla)
      : READING_INTERESTS.some((i) => i.id === reason)
        ? interestLabel(reason, isBangla)
        : reason;
    if (!reasons.includes(labelled) && !shared.includes(labelled)) {
      reasons.push(labelled);
    }
  }
  const sameLocation =
    u.sameLocation ||
    (myLocation &&
      u.location &&
      u.privacy?.showLocation !== false &&
      u.location.trim().toLowerCase() === myLocation.trim().toLowerCase());
  if (sameLocation) {
    reasons.push(
      isBangla ? `একই এলাকা: ${u.location}` : `Same area: ${u.location}`
    );
  }
  if (u.isMutual) {
    reasons.push(isBangla ? 'আপনারা পরস্পরকে follow করেন' : 'You follow each other');
  } else if (u.followsMe) {
    reasons.push(isBangla ? 'তিনি আপনাকে follow করেন' : 'Follows you');
  }
  if (reasons.length === 0 && u.matchScore > 0) {
    reasons.push(
      isBangla ? 'পাঠ্যরুচিতে ভালো মিল আছে' : 'Similar reading taste'
    );
  }
  return reasons;
}

export function ReadingPartnersPage() {
  const { isBangla } = useTranslation();
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const startDirectConversation = useMessagingStore(
    (s) => s.startDirectConversation
  );

  const [tab, setTab] = useState('recommended');
  const [genre, setGenre] = useState('');
  const [interest, setInterest] = useState('');
  const [locationInput, setLocationInput] = useState('');
  const location = useDebounce(locationInput.trim(), 400);

  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [myInterests, setMyInterests] = useState(null);
  const [myGenres, setMyGenres] = useState(null);
  const [myLocation, setMyLocation] = useState('');

  const [busy, setBusy] = useState('');
  const [chatBusy, setChatBusy] = useState('');
  const [pendingUnfollow, setPendingUnfollow] = useState(null);
  const requestSeq = useRef(0);
  const itemsRef = useRef(null);

  const load = useCallback(
    async (pageToLoad, append) => {
      const seq = ++requestSeq.current;
      if (append) setIsLoadingMore(true);
      else setError(null);
      try {
        const data = await usersApi.listReadingPartners({
          tab,
          genre,
          interest,
          location,
          page: pageToLoad,
          limit: PAGE_SIZE,
        });
        if (seq !== requestSeq.current) return;
        if (data.myInterests !== null) setMyInterests(data.myInterests);
        if (data.myGenres !== null) setMyGenres(data.myGenres);
        if (data.myLocation) setMyLocation(data.myLocation);
        const batch = (data.items || []).filter((u) =>
          passesFilters(u, { tab, genre, interest, location })
        );
        let added = batch.length;
        if (append) {
          const seen = new Set((itemsRef.current || []).map((x) => x.id));
          const fresh = batch.filter((x) => !seen.has(x.id));
          added = fresh.length;
          itemsRef.current = [...(itemsRef.current || []), ...fresh];
          setItems(itemsRef.current);
        } else {
          itemsRef.current = batch;
          setItems(batch);
        }
        setPage(pageToLoad);
        // A backend ignoring page returns the same rows again; stop
        // offering Load More when a page adds nothing new.
        setHasMore(Boolean(data.hasMore) && (!append || added > 0));
      } catch (err) {
        if (seq !== requestSeq.current) return;
        if (append) {
          toast.error(
            err?.message ||
              (isBangla ? 'আরও লোড করা যায়নি।' : 'Could not load more.')
          );
        } else {
          setError(err);
        }
      } finally {
        if (seq === requestSeq.current) setIsLoadingMore(false);
      }
    },
    [tab, genre, interest, location, isBangla]
  );

  useEffect(() => {
    itemsRef.current = null;
    setItems(null);
    setPage(1);
    setHasMore(false);
    load(1, false);
  }, [load]);

  const clearFilters = () => {
    setGenre('');
    setInterest('');
    setLocationInput('');
  };
  const hasFilters = Boolean(genre || interest || locationInput.trim());

  // Empty-interests CTA: only when we actually know they are empty
  // (response fields, falling back to the signed-in profile).
  const knownInterests = myInterests ?? currentUser?.interests ?? null;
  const knownGenres = myGenres ?? currentUser?.favoriteGenres ?? null;
  const showInterestsCta =
    items !== null &&
    ((knownInterests !== null && knownInterests.length === 0) ||
      (knownGenres !== null && knownGenres.length === 0));
  const effectiveMyLocation = myLocation || currentUser?.location || '';

  const doToggleFollow = async (u) => {
    setBusy(u.id);
    try {
      const r = await usersApi.toggleFollow(u.id);
      const following = r?.following ?? r?.isFollowing ?? !u.isFollowing;
      const mutual =
        r?.mutual ?? r?.followState?.isMutual ?? (following && u.followsMe);
      const followsMe =
        r?.followsMe ?? r?.followState?.followsMe ?? (mutual || u.followsMe);
      const conversationId = r?.conversationId || u.conversationId || '';
      setItems((prev) =>
        (prev || []).map((x) =>
          x.id === u.id
            ? { ...x, isFollowing: following, isMutual: mutual, followsMe, conversationId }
            : x
        )
      );
      if (following && mutual) {
        toast.success(
          isBangla
            ? `🎉 ${u.fullName} এখন আপনার পাঠসঙ্গী! Messenger-এ কথা বলতে পারবেন।`
            : `🎉 ${u.fullName} is now your reading partner! You can chat on Messenger.`,
          conversationId
            ? {
                action: {
                  label: isBangla ? 'চ্যাট করুন' : 'Chat',
                  onClick: () =>
                    navigate(`${ROUTES.MESSAGES}?conversation=${conversationId}`),
                },
              }
            : undefined
        );
      } else if (following) {
        toast.success(
          isBangla
            ? `${u.fullName}-কে follow করা হয়েছে। তিনি follow back করলেই চ্যাট খুলবে।`
            : `Now following ${u.fullName}. Chat unlocks when they follow back.`
        );
      } else {
        toast.success(
          isBangla
            ? `${u.fullName}-কে unfollow করা হয়েছে।`
            : `Unfollowed ${u.fullName}.`
        );
      }
    } catch (err) {
      toast.error(
        err?.message ||
          (isBangla ? 'কাজটি হয়নি, আবার চেষ্টা করুন।' : 'Something went wrong.')
      );
    } finally {
      setBusy('');
      setPendingUnfollow(null);
    }
  };

  const handleFollowClick = (u) => {
    // Unfollowing (Following or matched Partners) needs confirmation:
    // it also closes the Messenger chat for a matched pair.
    if (u.isFollowing) setPendingUnfollow(u);
    else doToggleFollow(u);
  };

  const openChat = async (u) => {
    if (u.conversationId) {
      navigate(`${ROUTES.MESSAGES}?conversation=${u.conversationId}`);
      return;
    }
    setChatBusy(u.id);
    try {
      const conversation = await startDirectConversation(u.id);
      navigate(`${ROUTES.MESSAGES}?conversation=${conversation.id}`);
    } catch (err) {
      toast.error(
        isFollowBackRequired(err)
          ? followBackRequiredText(isBangla)
          : err?.message ||
              (isBangla ? 'চ্যাট খোলা যায়নি।' : 'Could not open the chat.')
      );
    } finally {
      setChatBusy('');
    }
  };

  const emptyCopy = hasFilters
    ? {
        title: isBangla ? 'এই ফিল্টারে কাউকে পাওয়া যায়নি' : 'No one matches these filters',
        description: isBangla
          ? 'ফিল্টার বদলে বা মুছে আবার দেখুন।'
          : 'Try different filters, or clear them to see everyone.',
      }
    : tab === 'follows_you'
      ? {
          title: isBangla ? 'এখনো কেউ আপনাকে follow করেননি' : 'No one follows you yet',
          description: isBangla
            ? 'কেউ follow করলে এখানে দেখা যাবে — follow back করলেই তিনি আপনার পাঠসঙ্গী হবেন।'
            : 'When someone follows you they will appear here — follow back to become reading partners.',
        }
      : tab === 'matched'
        ? {
            title: isBangla ? 'এখনো কোনো পাঠসঙ্গী মেলেনি' : 'No matched partners yet',
            description: isBangla
              ? 'দুজনেই একে অপরকে follow করলেই পাঠসঙ্গী মিলবে এবং Messenger চ্যাট খুলবে।'
              : 'Follow each other to become reading partners and unlock Messenger chat.',
          }
        : {
            title: isBangla ? 'এখনো কোনো সঙ্গী পাওয়া যায়নি' : 'No partners yet',
            description: isBangla
              ? 'নতুন সদস্য যোগ দিলে আপনার আগ্রহ অনুযায়ী সঙ্গী সাজানো হবে।'
              : 'As new members join, partners will be matched to your interests.',
          };

  const selectClass =
    'h-10 px-3 rounded-xl border border-line bg-surface text-sm text-ink';

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'পাঠসঙ্গী খুঁজুন — পাঠশালা CBS' : 'Find Reading Partner — Pathshala CBS'}
        </title>
      </Helmet>
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-ink flex items-center gap-2">
            <HeartHandshake className="h-6 w-6 text-primary" />
            {isBangla ? 'পাঠসঙ্গী খুঁজুন' : 'Find Reading Partner'}
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            {isBangla
              ? 'আপনার আগ্রহ ও পছন্দের ধারার সাথে মিলিয়ে সঙ্গী সাজানো হয়েছে। দুজনেই follow করলেই Messenger-এ কথা বলা যাবে।'
              : 'Matched by your interests and favourite genres. Follow each other to unlock Messenger chat.'}
          </p>
        </div>

        {showInterestsCta && (
          <div className="card-surface p-4 flex flex-wrap items-center gap-3 border-accent/40">
            <Sparkles className="h-5 w-5 text-accent shrink-0" />
            <p className="flex-1 min-w-52 text-sm text-ink">
              {isBangla
                ? 'আপনার পাঠ্য আগ্রহ ও প্রিয় ধারা যোগ করলে আরও ভালো মিলের পাঠসঙ্গী সাজানো যাবে।'
                : 'Add your reading interests and favourite genres to get better-matched partners.'}
            </p>
            <Link to={ROUTES.EDIT_PROFILE}>
              <Button variant="primary" size="sm">
                {isBangla ? 'আগ্রহ যোগ করুন' : 'Add interests'}
              </Button>
            </Link>
          </div>
        )}

        <div
          role="tablist"
          aria-label={isBangla ? 'পাঠসঙ্গী তালিকা' : 'Reading partner lists'}
          className="flex flex-wrap gap-1.5"
        >
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={tab === t.key}
              onClick={() => setTab(t.key)}
              className={cn(
                'h-9 px-3.5 rounded-full text-sm font-semibold transition-colors cursor-pointer',
                tab === t.key
                  ? 'bg-primary text-white'
                  : 'border border-line bg-surface text-ink-muted hover:bg-surface-muted hover:text-ink'
              )}
            >
              {isBangla ? t.labelBn : t.labelEn}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select
            value={genre}
            onChange={(e) => setGenre(e.target.value)}
            aria-label={isBangla ? 'ধারা অনুযায়ী ফিল্টার' : 'Filter by genre'}
            className={selectClass}
          >
            <option value="">{isBangla ? 'সব ধারা' : 'All genres'}</option>
            {BOOK_GENRES.map((g) => (
              <option key={g.id} value={g.id}>
                {isBangla ? g.labelBn : g.labelEn}
              </option>
            ))}
          </select>
          <select
            value={interest}
            onChange={(e) => setInterest(e.target.value)}
            aria-label={isBangla ? 'আগ্রহ অনুযায়ী ফিল্টার' : 'Filter by interest'}
            className={selectClass}
          >
            <option value="">{isBangla ? 'সব আগ্রহ' : 'All interests'}</option>
            {READING_INTERESTS.map((i) => (
              <option key={i.id} value={i.id}>
                {isBangla ? i.labelBn : i.labelEn}
              </option>
            ))}
          </select>
          <div className="relative">
            <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted pointer-events-none" />
            <input
              type="search"
              value={locationInput}
              onChange={(e) => setLocationInput(e.target.value)}
              placeholder={isBangla ? 'এলাকা / শহর' : 'Location / city'}
              aria-label={isBangla ? 'এলাকা অনুযায়ী ফিল্টার' : 'Filter by location'}
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-line bg-surface text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-secondary/30"
            />
          </div>
        </div>
        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="inline-flex items-center gap-1 text-xs font-semibold text-secondary hover:underline cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
            {isBangla ? 'সব ফিল্টার মুছুন' : 'Clear all filters'}
          </button>
        )}

        {items === null && !error ? (
          <LoadingState />
        ) : error ? (
          <ErrorState error={error} onRetry={() => load(1, false)} />
        ) : items.length === 0 ? (
          <EmptyListState
            title={emptyCopy.title}
            description={emptyCopy.description}
            action={
              hasMore ? (
                <Button
                  variant="outline"
                  size="sm"
                  isLoading={isLoadingMore}
                  onClick={() => load(page + 1, true)}
                >
                  {isBangla ? 'আরও দেখুন' : 'Load more'}
                </Button>
              ) : hasFilters ? (
                <Button variant="outline" size="sm" onClick={clearFilters}>
                  {isBangla ? 'ফিল্টার মুছুন' : 'Clear filters'}
                </Button>
              ) : showInterestsCta ? (
                <Link to={ROUTES.EDIT_PROFILE}>
                  <Button variant="primary" size="sm">
                    {isBangla ? 'আগ্রহ যোগ করুন' : 'Add interests'}
                  </Button>
                </Link>
              ) : null
            }
          />
        ) : (
          <>
            <div className="grid sm:grid-cols-2 gap-4">
              {items.map((u) => {
                const reasons = matchReasons(u, isBangla, effectiveMyLocation);
                const sharedChips = [
                  ...(u.sharedGenres || []).map((id) => ({
                    key: `genre:${id}`,
                    label: genreLabel(id, isBangla),
                    shared: true,
                  })),
                  ...(u.sharedInterests || []).map((id) => ({
                    key: `interest:${id}`,
                    label: interestLabel(id, isBangla),
                    shared: true,
                  })),
                ].filter(
                  (chip, idx, arr) =>
                    arr.findIndex((c) => c.label === chip.label) === idx
                );
                const ownChips =
                  sharedChips.length === 0
                    ? (u.favoriteGenres || []).slice(0, 4).map((id) => ({
                        key: `genre:${id}`,
                        label: genreLabel(id, isBangla),
                        shared: false,
                      }))
                    : [];
                return (
                  <div key={u.id} className="card-surface p-5 space-y-3">
                    <div className="flex items-center gap-3">
                      <Link to={`/members/${u.username}`}>
                        <Avatar src={u.avatarUrl} name={u.fullName} size="lg" />
                      </Link>
                      <div className="min-w-0">
                        <Link
                          to={`/members/${u.username}`}
                          className="font-semibold text-ink hover:underline block truncate"
                        >
                          {u.fullName}
                        </Link>
                        <span className="text-xs text-ink-muted">@{u.username}</span>
                        {u.location && u.privacy?.showLocation !== false && (
                          <span className="flex items-center gap-1 text-xs text-ink-muted">
                            <MapPin className="h-3 w-3" />
                            {u.location}
                          </span>
                        )}
                      </div>
                      {u.isMutual && (
                        <Badge tone="accent" className="ml-auto">
                          {isBangla ? 'পাঠসঙ্গী' : 'Partner'}
                        </Badge>
                      )}
                    </div>
                    {u.bio && (
                      <p className="text-sm text-ink-muted line-clamp-2">{u.bio}</p>
                    )}
                    {reasons.length > 0 && (
                      <p className="text-xs font-medium text-primary">
                        {reasons.join(' · ')}
                      </p>
                    )}
                    {(sharedChips.length > 0 || ownChips.length > 0) && (
                      <div className="flex flex-wrap gap-1.5">
                        {[...sharedChips, ...ownChips].slice(0, 6).map((chip) => (
                          <span
                            key={chip.key}
                            className={cn(
                              'text-xs px-2 py-0.5 rounded-full',
                              chip.shared
                                ? 'bg-primary/10 text-primary'
                                : 'bg-surface-muted text-ink-muted'
                            )}
                          >
                            {chip.label}
                          </span>
                        ))}
                      </div>
                    )}
                    <div className="flex gap-2">
                      <button
                        type="button"
                        disabled={busy === u.id}
                        onClick={() => handleFollowClick(u)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-xl bg-primary text-white text-sm font-semibold disabled:opacity-60 cursor-pointer"
                      >
                        {u.isFollowing ? (
                          <UserCheck className="h-4 w-4" />
                        ) : (
                          <UserPlus className="h-4 w-4" />
                        )}
                        {u.isMutual
                          ? isBangla
                            ? 'পাঠসঙ্গী ✓'
                            : 'Partners ✓'
                          : u.isFollowing
                            ? 'Following'
                            : u.followsMe
                              ? isBangla
                                ? 'Follow back করুন'
                                : 'Follow back'
                              : isBangla
                                ? 'Follow করুন'
                                : 'Follow'}
                      </button>
                      {u.isMutual && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-9"
                          isLoading={chatBusy === u.id}
                          onClick={() => openChat(u)}
                        >
                          <MessageCircle className="h-4 w-4" />
                          {isBangla ? 'বার্তা' : 'Chat'}
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            {hasMore && (
              <div className="flex justify-center pt-1">
                <Button
                  variant="outline"
                  isLoading={isLoadingMore}
                  onClick={() => load(page + 1, true)}
                >
                  {isBangla ? 'আরও দেখুন' : 'Load more'}
                </Button>
              </div>
            )}
          </>
        )}

        <ConfirmDialog
          open={Boolean(pendingUnfollow)}
          title={
            pendingUnfollow
              ? isBangla
                ? `${pendingUnfollow.fullName}-কে unfollow করবেন?`
                : `Unfollow ${pendingUnfollow.fullName}?`
              : ''
          }
          description={
            pendingUnfollow?.isMutual
              ? isBangla
                ? 'Unfollow করলে আপনারা আর পাঠসঙ্গী থাকবেন না এবং Messenger চ্যাটও বন্ধ হয়ে যাবে।'
                : 'You will no longer be reading partners, and Messenger chat between you will close.'
              : isBangla
                ? 'Unfollow করলে তিনি follow back করলেও পাঠসঙ্গী মিলবে না, যতক্ষণ না আবার follow করেন।'
                : 'If they follow you back, you still will not be matched until you follow them again.'
          }
          confirmLabel={isBangla ? 'হ্যাঁ, unfollow করুন' : 'Yes, unfollow'}
          cancelLabel={isBangla ? 'বাতিল' : 'Cancel'}
          danger
          isLoading={Boolean(pendingUnfollow && busy === pendingUnfollow.id)}
          onConfirm={() => pendingUnfollow && doToggleFollow(pendingUnfollow)}
          onCancel={() => setPendingUnfollow(null)}
        />
      </div>
    </>
  );
}
