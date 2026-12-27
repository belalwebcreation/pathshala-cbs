import { useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BookOpen,
  Clock,
  Flag,
  MessageCircle,
  ScrollText,
  UserCheck,
  Users,
  UserX,
} from 'lucide-react';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { StatCard } from '@/components/admin/StatCard';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { useAdminStore } from '@/store/useAdminStore';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';

export function AdminDashboardPage() {
  const { isBangla } = useTranslation();
  const [days, setDays] = useState(30);
  const dashboard = useAdminStore((s) => s.dashboard);
  const analytics = useAdminStore((s) => s.analytics);
  const isLoading = useAdminStore((s) => s.isLoading);
  const error = useAdminStore((s) => s.error);
  const loadDashboard = useAdminStore((s) => s.loadDashboard);
  const loadAnalytics = useAdminStore((s) => s.loadAnalytics);

  useEffect(() => {
    loadDashboard().catch(() => {});
  }, [loadDashboard]);

  useEffect(() => {
    loadAnalytics(days).catch(() => {});
  }, [days, loadAnalytics]);

  const stats = dashboard?.stats || {};
  const pendingMembers = dashboard?.queues?.pendingApprovals || [];
  const recentReports = dashboard?.queues?.recentReports || [];

  const chartData = useMemo(() => {
    const byDate = new Map();
    for (const row of analytics?.postGrowth || []) {
      byDate.set(row.date, { label: row.date?.slice(5), posts: row.count, comments: 0 });
    }
    for (const row of analytics?.commentGrowth || []) {
      const entry = byDate.get(row.date) || { label: row.date?.slice(5), posts: 0, comments: 0 };
      entry.comments = row.count;
      byDate.set(row.date, entry);
    }
    return [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v);
  }, [analytics]);

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'অ্যাডমিন ড্যাশবোর্ড — পাঠশালা CBS' : 'Admin Dashboard — Pathshala CBS'}
        </title>
      </Helmet>

      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-ink">
              {isBangla ? 'কমিউনিটি সারসংক্ষেপ' : 'Dashboard Overview'}
            </h1>
            <p className="text-sm text-ink-muted mt-0.5">
              {isBangla
                ? 'সদস্য, পোস্ট, মন্তব্য ও মডারেশন কার্যক্রমের সামগ্রিক চিত্র।'
                : 'Aggregate community health, growth, and moderation activity.'}
            </p>
          </div>
        </div>

        {isLoading && !dashboard ? (
          <LoadingState rows={4} />
        ) : error && !dashboard ? (
          <ErrorState error={error} onRetry={() => loadDashboard().catch(() => {})} />
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard
                label={isBangla ? 'মোট সদস্য' : 'Total Members'}
                value={(stats.totalMembers ?? 0).toLocaleString()}
                helper={`+${stats.newMembersLast24h ?? 0} ${isBangla ? 'গত ২৪ ঘণ্টায়' : 'last 24h'}`}
                icon={Users}
                tone="primary"
              />
              <StatCard
                label={isBangla ? 'অনুমোদনের অপেক্ষায়' : 'Pending Approval'}
                value={stats.pendingMembers ?? 0}
                helper={`${stats.suspendedMembers ?? 0} ${isBangla ? 'জন স্থগিত' : 'suspended'}`}
                icon={UserCheck}
                tone="warning"
              />
              <StatCard
                label={isBangla ? 'মোট পোস্ট' : 'Total Posts'}
                value={(stats.totalPosts ?? 0).toLocaleString()}
                helper={`+${stats.postsLast24h ?? 0} ${isBangla ? 'গত ২৪ ঘণ্টায়' : 'last 24h'}`}
                icon={ScrollText}
                tone="secondary"
              />
              <StatCard
                label={isBangla ? 'অমীমাংসিত রিপোর্ট' : 'Open Reports'}
                value={stats.openReports ?? 0}
                icon={Flag}
                tone="danger"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <StatCard
                label={isBangla ? 'মোট মন্তব্য' : 'Total Comments'}
                value={(stats.totalComments ?? 0).toLocaleString()}
                icon={MessageCircle}
                tone="secondary"
              />
              <StatCard
                label={isBangla ? 'মোট বই রিভিউ' : 'Total Book Reviews'}
                value={(stats.totalReviews ?? 0).toLocaleString()}
                icon={BookOpen}
                tone="accent"
              />
              <StatCard
                label={isBangla ? 'স্থগিত অ্যাকাউন্ট' : 'Suspended Members'}
                value={stats.suspendedMembers ?? 0}
                icon={UserX}
                tone="warning"
              />
            </div>

            <Card className="p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-ink">
                    {isBangla ? 'কমিউনিটি অ্যাক্টিভিটি চার্ট' : 'Community Activity'}
                  </h2>
                  <p className="text-xs text-ink-muted">
                    {isBangla ? 'দৈনিক পোস্ট ও মন্তব্যের প্রবণতা' : 'Daily post and comment trends'}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {[7, 30, 90].map((value) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setDays(value)}
                      className={cn(
                        'px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors',
                        days === value
                          ? 'bg-primary text-white'
                          : 'bg-surface-muted text-ink-muted hover:text-ink'
                      )}
                    >
                      {value} {isBangla ? 'দিন' : 'days'}
                    </button>
                  ))}
                </div>
              </div>

              {chartData.length === 0 ? (
                <EmptyListState
                  title={isBangla ? 'এই সময়ে কোনো কার্যক্রম নেই' : 'No activity in this period'}
                />
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.25)" />
                      <XAxis dataKey="label" tick={{ fill: '#64748B', fontSize: 12 }} />
                      <YAxis tick={{ fill: '#64748B', fontSize: 12 }} allowDecimals={false} />
                      <Tooltip />
                      <Bar dataKey="posts" name={isBangla ? 'পোস্ট' : 'Posts'} fill="#243B64" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="comments" name={isBangla ? 'মন্তব্য' : 'Comments'} fill="#3563A9" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <Card className="p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-ink inline-flex items-center gap-2">
                    <Clock className="h-4 w-4 text-warning" />
                    {isBangla ? 'অনুমোদনের অপেক্ষায় সদস্য' : 'Pending Approvals'}
                  </h2>
                  <Link to={ROUTES.ADMIN_MEMBERS}>
                    <Button size="sm" variant="ghost">
                      {isBangla ? 'সব দেখুন →' : 'View all →'}
                    </Button>
                  </Link>
                </div>
                {pendingMembers.length === 0 ? (
                  <p className="text-sm text-ink-muted py-4 text-center">
                    {isBangla ? 'কোনো পেন্ডিং আবেদন নেই।' : 'No pending registrations.'}
                  </p>
                ) : (
                  <div className="divide-y divide-line">
                    {pendingMembers.map((m) => (
                      <div key={m.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                        <div className="min-w-0">
                          <p className="font-semibold text-ink truncate">{m.fullName}</p>
                          <p className="text-xs text-ink-muted">@{m.username}</p>
                        </div>
                        <Badge tone="warning">{isBangla ? 'পেন্ডিং' : 'Pending'}</Badge>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-ink inline-flex items-center gap-2">
                    <Flag className="h-4 w-4 text-danger" />
                    {isBangla ? 'সাম্প্রতিক রিপোর্ট' : 'Recent Reports'}
                  </h2>
                  <Link to={ROUTES.ADMIN_REPORTS}>
                    <Button size="sm" variant="ghost">
                      {isBangla ? 'সব দেখুন →' : 'View all →'}
                    </Button>
                  </Link>
                </div>
                {recentReports.length === 0 ? (
                  <p className="text-sm text-ink-muted py-4 text-center">
                    {isBangla ? 'কোনো অমীমাংসিত রিপোর্ট নেই।' : 'No open reports.'}
                  </p>
                ) : (
                  <div className="divide-y divide-line">
                    {recentReports.map((rep) => (
                      <div key={rep.id} className="py-3 space-y-1 text-sm">
                        <div className="flex items-center justify-between gap-2">
                          <p className="font-semibold text-ink truncate">{rep.reason}</p>
                          <Badge tone={rep.status === 'open' ? 'danger' : 'warning'}>
                            {rep.status}
                          </Badge>
                        </div>
                        <p className="text-xs text-ink-muted truncate">{rep.targetSummary}</p>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </>
        )}
      </div>
    </>
  );
}
