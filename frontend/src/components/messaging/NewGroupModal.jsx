import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Search, Users, X } from 'lucide-react';
import { toast } from 'sonner';
import { Avatar } from '@/components/common/Avatar';
import { Button } from '@/components/common/Button';
import { Input, Textarea } from '@/components/forms/Input';
import { conversationsApi } from '@/services/api';
import { useMessagingStore } from '@/store/useMessagingStore';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';

/**
 * Create a Messenger group chat. The member picker lists only
 * mutual-follow members (GET /conversations/mutual-members) — the
 * admin-only /users directory must never be used here, regular
 * members get 403 from it and non-mutual members cannot be added.
 *
 * onCreated(conversation) fires after the group exists and is already
 * the active conversation in the messaging store.
 */
export function NewGroupModal({ open, onClose, onCreated }) {
  const { isBangla } = useTranslation();
  const createGroup = useMessagingStore((s) => s.createGroup);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [members, setMembers] = useState(null); // null = loading
  const [membersError, setMembersError] = useState(null);
  const [query, setQuery] = useState('');
  const [selectedIds, setSelectedIds] = useState([]);
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    setMembers(null);
    setMembersError(null);
    conversationsApi
      .mutualMembers()
      .then((items) => {
        if (!cancelled) setMembers(items);
      })
      .catch((error) => {
        if (!cancelled) {
          setMembers([]);
          setMembersError(error);
        }
      });
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      cancelled = true;
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (members || []).filter(
      (m) =>
        !q ||
        m.fullName?.toLowerCase().includes(q) ||
        m.username?.toLowerCase().includes(q)
    );
  }, [members, query]);

  if (!open) return null;

  const toggleMember = (id) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const reset = () => {
    setName('');
    setDescription('');
    setQuery('');
    setSelectedIds([]);
  };

  const handleCreate = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error(isBangla ? 'গ্রুপের নাম লিখুন।' : 'Enter a group name.');
      return;
    }
    if (selectedIds.length === 0) {
      toast.error(
        isBangla ? 'অন্তত একজন সদস্য নির্বাচন করুন।' : 'Select at least one member.'
      );
      return;
    }
    const chosen = (members || [])
      .filter((m) => selectedIds.includes(m.id))
      .map((m) => ({
        id: m.id,
        fullName: m.fullName,
        username: m.username,
        role: 'member',
        online: false,
      }));
    setIsCreating(true);
    try {
      const group = await createGroup({
        name: name.trim(),
        description: description.trim(),
        memberList: chosen,
      });
      reset();
      toast.success(isBangla ? 'নতুন গ্রুপ তৈরি হয়েছে!' : 'Group created!');
      onClose?.();
      onCreated?.(group);
    } catch (err) {
      toast.error(
        err?.message ||
          (isBangla ? 'গ্রুপ তৈরি করা যায়নি।' : 'Could not create the group.')
      );
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isBangla ? 'নতুন গ্রুপ তৈরি করুন' : 'Create a new group'}
        className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border border-line bg-surface p-5 space-y-4 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          <span className="h-9 w-9 rounded-full bg-primary/10 text-primary inline-flex items-center justify-center">
            <Users className="h-5 w-5" />
          </span>
          <h2 className="flex-1 text-base font-bold text-ink">
            {isBangla ? 'নতুন গ্রুপ তৈরি করুন' : 'Create a New Group'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label={isBangla ? 'বন্ধ করুন' : 'Close'}
            className="h-8 w-8 rounded-full inline-flex items-center justify-center text-ink-muted hover:bg-surface-muted cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            id="new-group-name"
            label={isBangla ? 'গ্রুপের নাম *' : 'Group name *'}
            placeholder={
              isBangla ? 'যেমন: বিশ্বসাহিত্য আড্ডা' : 'e.g., World Classics Circle'
            }
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus
          />
          <Textarea
            id="new-group-desc"
            rows={2}
            label={isBangla ? 'বিবরণ' : 'Description'}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />

          <div className="space-y-2">
            <p className="text-sm font-medium text-ink">
              {isBangla ? 'সদস্য নির্বাচন করুন' : 'Select members'}
              {selectedIds.length > 0 && (
                <span className="text-ink-muted font-normal">
                  {' '}
                  ({selectedIds.length} {isBangla ? 'জন নির্বাচিত' : 'selected'})
                </span>
              )}
            </p>
            <p className="text-xs text-ink-muted leading-relaxed">
              {isBangla
                ? 'শুধু যারা আপনাকে follow back করেছেন, তাদেরই গ্রুপে যোগ করা যাবে।'
                : 'Only members who follow you back can be added to a group.'}
            </p>
            <label className="relative block">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted pointer-events-none" />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={isBangla ? 'সদস্য খুঁজুন...' : 'Search members...'}
                className="w-full h-10 pl-10 pr-4 rounded-full bg-surface-muted text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-secondary/35"
              />
            </label>

            <div className="max-h-56 overflow-y-auto rounded-xl border border-line p-1.5 space-y-0.5">
              {members === null ? (
                <p className="px-3 py-6 text-center text-sm text-ink-muted">
                  {isBangla ? 'সদস্য লোড হচ্ছে…' : 'Loading members…'}
                </p>
              ) : membersError ? (
                <p className="px-3 py-6 text-center text-sm text-ink-muted">
                  {membersError.message ||
                    (isBangla
                      ? 'সদস্য তালিকা লোড করা যায়নি।'
                      : 'Could not load members.')}
                </p>
              ) : filtered.length === 0 ? (
                <div className="px-3 py-6 text-center text-sm leading-relaxed text-ink-muted space-y-2">
                  <p>
                    {(members || []).length === 0
                      ? isBangla
                        ? 'এখনো কোনো বন্ধু নেই। যারা আপনাকে follow back করেছেন, শুধু তাদেরই গ্রুপে যোগ করা যাবে।'
                        : 'No friends yet. Only members who follow you back can be added.'
                      : isBangla
                        ? 'এই নামে কোনো সদস্য পাওয়া যায়নি।'
                        : 'No members match your search.'}
                  </p>
                  {(members || []).length === 0 && (
                    <Link
                      to={ROUTES.READING_PARTNERS}
                      onClick={onClose}
                      className="inline-block font-semibold text-secondary hover:underline"
                    >
                      {isBangla ? 'পাঠসঙ্গী খুঁজুন →' : 'Find reading partners →'}
                    </Link>
                  )}
                </div>
              ) : (
                filtered.map((m) => {
                  const active = selectedIds.includes(m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => toggleMember(m.id)}
                      aria-pressed={active}
                      className={cn(
                        'w-full flex items-center gap-3 px-2.5 py-2 rounded-xl text-left transition-colors cursor-pointer',
                        active ? 'bg-primary/10' : 'hover:bg-surface-muted'
                      )}
                    >
                      <Avatar name={m.fullName} src={m.avatarUrl} size="md" />
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-semibold truncate text-ink">
                          {m.fullName}
                        </span>
                        <span className="block text-xs truncate text-ink-muted">
                          @{m.username}
                        </span>
                      </span>
                      <span
                        className={cn(
                          'h-5 w-5 rounded-full border inline-flex items-center justify-center shrink-0',
                          active
                            ? 'bg-primary border-primary text-white'
                            : 'border-line text-transparent'
                        )}
                      >
                        <Check className="h-3 w-3" />
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              {isBangla ? 'বাতিল' : 'Cancel'}
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={isCreating}
              disabled={!name.trim() || selectedIds.length === 0}
            >
              {isBangla ? 'গ্রুপ তৈরি করুন' : 'Create Group'}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
