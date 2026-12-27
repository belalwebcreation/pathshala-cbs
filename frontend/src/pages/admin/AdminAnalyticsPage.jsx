import { useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Card } from '@/components/common/Card';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { useAdminStore } from '@/store/useAdminStore';
import { useTranslation } from '@/hooks/useTranslation';
import { cn } from '@/utils/cn';

const PIE_COLORS = ['#243B64', '#3563A9', '#C9A227', '#2E7D5B', '#8B5E83', '#B5541E'];

export function AdminAnalyticsPage() {
  const { isBangla } = useTranslation();
  const [days, setDays] = useState(30);
  const analytics = useAdminStore((s) => s.analytics);
  const loadAnalytics = useAdminStore((s) => s.loadAnalytics);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    setIsLoading(true);
    loadAnalytics(days)
      .catch((err) => setError(err))
      .finally(() => setIsLoading(false));
  }, [days, loadAnalytics]);

  const growthData = useMemo(() => {
    const byDate = new Map();
    const add = (rows, key) => {
      for (const row of rows || []) {
        const entry = byDate.get(row.date) || {
          label: row.date?.slice(5),
          members: 0,
          posts: 0,
          comments: 0,
        };
        entry[key] = row.count;
        byDate.set(row.date, entry);
      }
    };
    add(analytics?.memberGrowth, 'members');
    add(analytics?.postGrowth, 'posts');
    add(analytics?.commentGrowth, 'comments');
    return [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v);
  }, [analytics]);

  const postTypes = (analytics?.postsByType || []).map((row, i) => ({
    name: row.postType,
    value: row.count,
    color: PIE_COLORS[i % PIE_COLORS.length],
  }));
  const totalTypedPosts = postTypes.reduce((sum, row) => sum + row.value, 0);

  const breakdowns = [
    {
      titleBn: 'ক্যাটাগরি অনুযায়ী পোস্ট',
      titleEn: 'Posts by Category',
      rows: (analytics?.postsByCategory || []).map((r) => ({ label: r.category, count: r.count })),
    },
    {
      titleBn: 'রোল অনুযায়ী সদস্য',
      titleEn: 'Members by Role',
      rows: (analytics?.membersByRole || []).map((r) => ({ label: r.role, count: r.count })),
    },
    {
      titleBn: 'স্ট্যাটাস অনুযায়ী সদস্য',
      titleEn: 'Members by Status',
      rows: (analytics?.membersByStatus || []).map((r) => ({ label: r.status, count: r.count })),
    },
    {
      titleBn: 'স্ট্যাটাস অনুযায়ী রিপোর্ট',
      titleEn: 'Reports by Status',
      rows: (analytics?.reportsByStatus || []).map((r) => ({ label: r.status, count: r.count })),
    },
  ];

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'অ্যানালিটিক্স — অ্যাডমিন | পাঠশালা CBS' : 'Analytics — Admin | Pathshala CBS'}</title>
      </Helmet>

      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-ink">
              {isBangla ? 'অ্যানালিটিক্স ও গ্রোথ ইনসাইট' : 'Analytics & Growth Insights'}
            </h1>
            <p className="text-sm text-ink-muted mt-0.5">
              {isBangla
                ? 'সদস্য, পোস্ট ও মন্তব্যের বৃদ্ধি এবং সামগ্রিক মেসেজিং সংখ্যা।'
                : 'Member, post, and comment growth plus aggregate messaging counts.'}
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

        {isLoading && !analytics ? (
          <LoadingState rows={3} />
        ) : error && !analytics ? (
          <ErrorState
            error={error}
            onRetry={() => {
              setError(null);
              setIsLoading(true);
              loadAnalytics(days)
                .catch((err) => setError(err))
                .finally(() => setIsLoading(false));
            }}
          />
        ) : (
          <>
            <Card className="p-5 sm:p-6 space-y-4">
              <h2 className="text-base font-bold text-ink">
                {isBangla ? 'দৈনিক বৃদ্ধি' : 'Daily Growth'}
              </h2>
              {growthData.length === 0 ? (
                <EmptyListState
                  title={isBangla ? 'এই সময়ে কোনো কার্যক্রম নেই' : 'No activity in this period'}
                />
              ) : (
                <div className="h-72 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={growthData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.25)" />
                      <XAxis dataKey="label" tick={{ fill: '#64748B', fontSize: 12 }} />
                      <YAxis tick={{ fill: '#64748B', fontSize: 12 }} allowDecimals={false} />
                      <Tooltip />
                      <Area type="monotone" dataKey="members" name={isBangla ? 'নতুন সদস্য' : 'New Members'} stroke="#3563A9" fill="#3563A9" fillOpacity={0.2} strokeWidth={2.5} />
                      <Area type="monotone" dataKey="posts" name={isBangla ? 'পোস্ট' : 'Posts'} stroke="#243B64" fill="#243B64" fillOpacity={0.15} strokeWidth={2} />
                      <Area type="monotone" dataKey="comments" name={isBangla ? 'মন্তব্য' : 'Comments'} stroke="#C9A227" fill="#C9A227" fillOpacity={0.15} strokeWidth={2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </Card>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <Card className="p-5 sm:p-6 space-y-4">
                <h2 className="text-base font-bold text-ink">
                  {isBangla ? 'পোস্টের ধরনের অনুপাত' : 'Post Type Distribution'}
                </h2>
                {postTypes.length === 0 ? (
                  <EmptyListState title={isBangla ? 'এখনো কোনো পোস্ট নেই' : 'No posts yet'} />
                ) : (
                  <>
                    <div className="h-64 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie data={postTypes} dataKey="value" nameKey="name" innerRadius={52} outerRadius={88} paddingAngle={3}>
                            {postTypes.map((entry) => (
                              <Cell key={entry.name} fill={entry.color} />
                            ))}
                          </Pie>
                          <Tooltip />
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="flex flex-wrap gap-3 text-xs">
                      {postTypes.map((item) => (
                        <span key={item.name} className="inline-flex items-center gap-1.5 text-ink">
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                          {item.name} ({item.value}
                          {totalTypedPosts > 0
                            ? ` · ${Math.round((item.value / totalTypedPosts) * 100)}%`
                            : ''}
                          )
                        </span>
                      ))}
                    </div>
                  </>
                )}
              </Card>

              <Card className="p-5 sm:p-6 space-y-4">
                <div>
                  <h2 className="text-base font-bold text-ink">
                    {isBangla ? 'মেসেজিং (সামগ্রিক সংখ্যা)' : 'Messaging (aggregate counts)'}
                  </h2>
                  <p className="text-xs text-ink-muted mt-0.5">
                    {isBangla
                      ? 'কোনো সদস্যের প্রাইভেট বার্তা বা ফাইল এখানে দেখানো হয় না — শুধু মোট সংখ্যা।'
                      : 'No private message content or files are exposed — totals only.'}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-4 pt-2">
                  <div className="rounded-xl bg-surface-muted p-4 text-center">
                    <p className="text-2xl font-bold text-ink">
                      {(analytics?.messaging?.conversationCount ?? 0).toLocaleString()}
                    </p>
                    <p className="text-xs text-ink-muted mt-1">
                      {isBangla ? 'মোট কথোপকথন' : 'Conversations'}
                    </p>
                  </div>
                  <div className="rounded-xl bg-surface-muted p-4 text-center">
                    <p className="text-2xl font-bold text-ink">
                      {(analytics?.messaging?.messageCount ?? 0).toLocaleString()}
                    </p>
                    <p className="text-xs text-ink-muted mt-1">
                      {isBangla ? 'মোট বার্তা' : 'Messages'}
                    </p>
                  </div>
                </div>
                <p className="text-xs text-ink-muted">
                  {isBangla
                    ? 'স্টোরেজ স্বাস্থ্যের কোনো সামগ্রিক হিসাব ব্যাকএন্ড দেয় না, তাই তা এখানে দেখানো হচ্ছে না।'
                    : 'The backend reports no aggregate storage-health metric, so none is shown here.'}
                </p>
              </Card>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
              {breakdowns.map((section) => (
                <Card key={section.titleEn} className="p-5 space-y-3">
                  <h2 className="text-base font-bold text-ink">
                    {isBangla ? section.titleBn : section.titleEn}
                  </h2>
                  {section.rows.length === 0 ? (
                    <p className="text-sm text-ink-muted">
                      {isBangla ? 'কোনো ডেটা নেই।' : 'No data yet.'}
                    </p>
                  ) : (
                    <div className="divide-y divide-line">
                      {section.rows.map((row) => (
                        <div key={row.label} className="py-2 flex items-center justify-between text-sm">
                          <span className="text-ink">{row.label}</span>
                          <span className="font-semibold text-ink">{row.count.toLocaleString()}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>
              ))}
            </div>
          </>
        )}
      </div>
    </>
  );
}
