import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Search } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { useAdminStore } from '@/store/useAdminStore';
import { useTranslation } from '@/hooks/useTranslation';
import { useAuthStore } from '@/store/useAuthStore';

const STATUS_TONE = {
  active: 'success',
  pending: 'warning',
  suspended: 'danger',
  banned: 'danger',
};

const ROLE_OPTIONS = [
  'member',
  'community_manager',
  'content_moderator',
  'moderator',
  'admin',
  'super_admin',
];

export function AdminMembersPage() {
  const { isBangla } = useTranslation();
  const currentUser = useAuthStore((s) => s.user);
  const isSuperAdmin = currentUser?.role === 'super_admin';
  const members = useAdminStore((s) => s.members);
  const updateStatus = useAdminStore((s) => s.updateMemberStatus);
  const updateRole = useAdminStore((s) => s.updateMemberRole);
  const loadMembers = useAdminStore((s) => s.loadMembers);
  const isLoading = useAdminStore((s) => s.isLoading);
  const error = useAdminStore((s) => s.error);

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  useEffect(() => {
    const timer = setTimeout(() => {
      loadMembers({
        ...(query.trim() ? { search: query.trim() } : {}),
        ...(statusFilter !== 'all' ? { status: statusFilter } : {}),
      }).catch(() => {});
    }, 300);
    return () => clearTimeout(timer);
  }, [query, statusFilter, loadMembers]);

  const filtered = members;

  const handleStatus = async (member, status, successBn, successEn) => {
    try {
      await updateStatus(member.id, status);
      toast.success(isBangla ? successBn : successEn);
    } catch (err) {
      toast.error(err?.message || 'Failed.');
    }
  };

  const handleRole = async (member, role) => {
    try {
      await updateRole(member.id, role);
      toast.success(
        isBangla ? `@${member.username}-এর রোল আপডেট হয়েছে।` : `Updated role for @${member.username}.`
      );
    } catch (err) {
      toast.error(err?.message || 'Failed.');
    }
  };

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'সদস্য ব্যবস্থাপনা — অ্যাডমিন' : 'Members — Admin'}</title>
      </Helmet>

      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'সদস্য ব্যবস্থাপনা' : 'Member Management'}
          </h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {isBangla
              ? 'নিবন্ধন অনুমোদন/বাতিল, সাসপেন্ড/ব্যান এবং মডারেটর রোল নির্ধারণ করুন।'
              : 'Approve registrations, manage account statuses, and assign roles.'}
          </p>
        </div>

        <Card className="p-4 flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isBangla ? 'নাম বা ইউজারনেম খুঁজুন...' : 'Search name or username...'}
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-line bg-bg text-sm text-ink"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter status"
            className="h-10 px-3 rounded-xl border border-line bg-bg text-sm text-ink sm:w-44"
          >
            <option value="all">{isBangla ? 'সব অবস্থা' : 'All statuses'}</option>
            <option value="active">{isBangla ? 'সক্রিয়' : 'Active'}</option>
            <option value="pending">{isBangla ? 'পেন্ডিং' : 'Pending'}</option>
            <option value="suspended">{isBangla ? 'স্থগিত' : 'Suspended'}</option>
            <option value="banned">{isBangla ? 'নিষিদ্ধ' : 'Banned'}</option>
          </select>
        </Card>

        {isLoading && members.length === 0 ? (
          <LoadingState rows={4} />
        ) : error && members.length === 0 ? (
          <ErrorState error={error} onRetry={() => loadMembers().catch(() => {})} />
        ) : filtered.length === 0 ? (
          <EmptyListState
            title={isBangla ? 'কোনো সদস্য পাওয়া যায়নি' : 'No members found'}
          />
        ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-surface-muted/70 text-xs font-semibold text-ink-muted uppercase">
                <tr>
                  <th className="px-4 py-3">{isBangla ? 'সদস্য' : 'Member'}</th>
                  <th className="px-4 py-3">{isBangla ? 'স্ট্যাটাস' : 'Status'}</th>
                  <th className="px-4 py-3">{isBangla ? 'রোল' : 'Role'}</th>
                  <th className="px-4 py-3">{isBangla ? 'পোস্ট/কমেন্ট' : 'Activity'}</th>
                  <th className="px-4 py-3">{isBangla ? 'Drive' : 'Drive'}</th>
                  <th className="px-4 py-3 text-right">{isBangla ? 'অ্যাকশন' : 'Actions'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.map((m) => (
                  <tr key={m.id} className="hover:bg-bg/60">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-ink">{m.fullName}</p>
                      <p className="text-xs text-ink-muted">@{m.username}</p>
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone={STATUS_TONE[m.status] || 'neutral'}>{m.status}</Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Badge tone={m.role === 'super_admin' ? 'danger' : m.role === 'member' ? 'neutral' : 'success'}>
                          {m.role}
                        </Badge>
                        {isSuperAdmin && m.id !== currentUser?.id && (
                          <select
                            value={m.role}
                            onChange={(e) => handleRole(m, e.target.value)}
                            aria-label={`Role for ${m.username}`}
                            className="h-8 px-2 rounded-lg border border-line bg-surface text-xs text-ink"
                          >
                            {ROLE_OPTIONS.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-muted whitespace-nowrap">
                      {m.postsCount} / {m.commentsCount}
                    </td>
                    <td className="px-4 py-3">
                      <Badge tone="neutral" title={isBangla ? 'ব্যাকএন্ড এই তথ্য দেয় না' : 'Not reported by the backend'}>
                        —
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5 justify-end">
                        {m.status === 'pending' && (
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => handleStatus(m, 'active', 'সদস্য অনুমোদিত।', 'Member approved.')}
                          >
                            {isBangla ? 'অনুমোদন' : 'Approve'}
                          </Button>
                        )}
                        {m.status === 'active' && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleStatus(m, 'suspended', 'অ্যাকাউন্ট স্থগিত করা হয়েছে।', 'Member suspended.')}
                          >
                            {isBangla ? 'স্থগিত' : 'Suspend'}
                          </Button>
                        )}
                        {(m.status === 'active' || m.status === 'suspended') && (
                          <Button
                            size="sm"
                            variant="danger"
                            onClick={() => handleStatus(m, 'banned', 'সদস্য নিষিদ্ধ করা হয়েছে।', 'Member banned.')}
                          >
                            {isBangla ? 'ব্যান' : 'Ban'}
                          </Button>
                        )}
                        {(m.status === 'suspended' || m.status === 'banned') && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleStatus(m, 'active', 'পুনরায় সক্রিয় করা হয়েছে।', 'Member restored.')}
                          >
                            {isBangla ? 'সক্রিয় করুন' : 'Restore'}
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
        )}
      </div>
    </>
  );
}
