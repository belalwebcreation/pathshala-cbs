import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Search } from 'lucide-react';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { useAdminStore } from '@/store/useAdminStore';
import { useTranslation } from '@/hooks/useTranslation';
import { formatRelativeDate } from '@/utils/cn';

export function AdminAuditLogsPage() {
  const { isBangla, lang } = useTranslation();
  const logs = useAdminStore((s) => s.auditLogs);
  const loadAuditLogs = useAdminStore((s) => s.loadAuditLogs);
  const [query, setQuery] = useState('');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadAuditLogs()
      .catch((err) => setError(err))
      .finally(() => setIsLoading(false));
  }, [loadAuditLogs]);

  const q = query.trim().toLowerCase();
  const filtered = q
    ? logs.filter(
        (l) =>
          l.actor.toLowerCase().includes(q) ||
          l.action.toLowerCase().includes(q) ||
          l.target.toLowerCase().includes(q)
      )
    : logs;

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'অডিট লগ — অ্যাডমিন' : 'Audit Logs — Admin'}</title>
      </Helmet>

      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'অডিট লগ' : 'Audit Logs'}
          </h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {isBangla
              ? 'সকল প্রশাসনিক ও মডারেশন পরিবর্তনের স্বচ্ছ রেকর্ড।'
              : 'Immutable trail of administrative and moderation actions.'}
          </p>
        </div>

        <Card className="p-4">
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isBangla ? 'অ্যাক্টর, অ্যাকশন বা টার্গেট খুঁজুন...' : 'Filter actor, action, or target...'}
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-line bg-bg text-sm text-ink"
            />
          </div>
        </Card>

        {isLoading && logs.length === 0 ? (
          <LoadingState rows={4} />
        ) : error && logs.length === 0 ? (
          <ErrorState
            error={error}
            onRetry={() => {
              setError(null);
              setIsLoading(true);
              loadAuditLogs().catch((err) => setError(err)).finally(() => setIsLoading(false));
            }}
          />
        ) : filtered.length === 0 ? (
          <EmptyListState title={isBangla ? 'কোনো অডিট লগ নেই' : 'No audit logs found'} />
        ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-surface-muted/70 text-xs font-semibold text-ink-muted uppercase">
                <tr>
                  <th className="px-4 py-3">{isBangla ? 'অ্যাকশন' : 'Action'}</th>
                  <th className="px-4 py-3">{isBangla ? 'অ্যাক্টর' : 'Actor'}</th>
                  <th className="px-4 py-3">{isBangla ? 'টার্গেট' : 'Target'}</th>
                  <th className="px-4 py-3">{isBangla ? 'সময়' : 'Timestamp'}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {filtered.map((log) => (
                  <tr key={log.id} className="hover:bg-bg/60">
                    <td className="px-4 py-3">
                      <Badge tone="secondary">{log.action}</Badge>
                    </td>
                    <td className="px-4 py-3 text-xs">
                      <strong className="text-ink">@{log.actor}</strong>
                      <span className="text-ink-muted"> ({log.role})</span>
                    </td>
                    <td className="px-4 py-3 text-xs text-ink">{log.target}</td>
                    <td className="px-4 py-3 text-xs text-ink-muted whitespace-nowrap">
                      {formatRelativeDate(log.createdAt, lang)}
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
