import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { HeartHandshake, MapPin, MessageCircle, UserPlus, UserCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Avatar } from '@/components/common/Avatar';
import { Badge } from '@/components/common/Badge';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { usersApi } from '@/services/api';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';

export function ReadingPartnersPage() {
  const { isBangla } = useTranslation();
  const [items, setItems] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState('');

  const load = () => {
    setError(null);
    usersApi.listReadingPartners()
      .then((d) => setItems(d.items))
      .catch((e) => setError(e));
  };
  useEffect(load, []);

  const follow = async (u) => {
    setBusy(u.id);
    try {
      const r = await usersApi.toggleFollow(u.id);
      setItems((prev) => prev.map((x) => x.id === u.id
        ? { ...x, isFollowing: r.isFollowing, isMutual: r.followState?.isMutual ?? x.isMutual }
        : x));
      if (r.isFollowing && r.followState?.isMutual) {
        toast.success(isBangla ? 'পাঠসঙ্গী মিলেছে! এখন Messenger-এ কথা বলতে পারবেন।' : 'Reading partner matched! You can chat now.');
      }
    } catch { toast.error(isBangla ? 'কাজটি হয়নি, আবার চেষ্টা করুন।' : 'Something went wrong.'); }
    setBusy('');
  };

  return (
    <>
      <Helmet><title>{isBangla ? 'পাঠসঙ্গী খুঁজুন — পাঠশালা CBS' : 'Find Reading Partner — Pathshala CBS'}</title></Helmet>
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
        {items === null && !error ? <LoadingState />
          : error ? <ErrorState error={error} onRetry={load} />
          : items.length === 0 ? <EmptyListState message={isBangla ? 'এখনো কোনো সঙ্গী পাওয়া যায়নি।' : 'No partners yet.'} />
          : (
            <div className="grid sm:grid-cols-2 gap-4">
              {items.map((u) => (
                <div key={u.id} className="card-surface p-5 space-y-3">
                  <div className="flex items-center gap-3">
                    <Link to={`/members/${u.username}`}><Avatar src={u.avatarUrl} name={u.fullName} size="lg" /></Link>
                    <div className="min-w-0">
                      <Link to={`/members/${u.username}`} className="font-semibold text-ink hover:underline block truncate">{u.fullName}</Link>
                      <span className="text-xs text-ink-muted">@{u.username}</span>
                      {u.location && u.privacy?.showLocation !== false && (
                        <span className="flex items-center gap-1 text-xs text-ink-muted"><MapPin className="h-3 w-3" />{u.location}</span>
                      )}
                    </div>
                    {u.matchScore > 0 && <Badge tone="accent" className="ml-auto">{u.matchScore} {isBangla ? 'মিল' : 'match'}</Badge>}
                  </div>
                  {u.bio && <p className="text-sm text-ink-muted line-clamp-2">{u.bio}</p>}
                  <div className="flex flex-wrap gap-1.5">
                    {[...(u.sharedGenres || []), ...(u.sharedInterests || [])].slice(0, 6).map((g) => (
                      <span key={g} className="text-xs px-2 py-0.5 rounded-full bg-primary/10 text-primary">{g}</span>
                    ))}
                    {u.matchScore === 0 && (u.favoriteGenres || []).slice(0, 4).map((g) => (
                      <span key={g} className="text-xs px-2 py-0.5 rounded-full bg-surface-muted text-ink-muted">{g}</span>
                    ))}
                  </div>
                  <div className="flex gap-2">
                    <button type="button" disabled={busy === u.id} onClick={() => follow(u)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-xl bg-primary text-white text-sm font-semibold disabled:opacity-60 cursor-pointer">
                      {u.isFollowing ? <UserCheck className="h-4 w-4" /> : <UserPlus className="h-4 w-4" />}
                      {u.isMutual ? (isBangla ? 'পাঠসঙ্গী ✓' : 'Partners ✓')
                        : u.isFollowing ? (isBangla ? 'Following' : 'Following')
                        : u.followsMe ? (isBangla ? 'Follow back করুন' : 'Follow back')
                        : (isBangla ? 'Follow করুন' : 'Follow')}
                    </button>
                    {u.isMutual && (
                      <Link to={ROUTES.MESSAGES} className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-line text-sm font-semibold text-ink hover:bg-surface-muted">
                        <MessageCircle className="h-4 w-4" />{isBangla ? 'বার্তা' : 'Chat'}
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
      </div>
    </>
  );
}
