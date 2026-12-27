import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { HardDrive, ShieldCheck } from 'lucide-react';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { useAdminStore } from '@/store/useAdminStore';
import { useTranslation } from '@/hooks/useTranslation';

export function AdminStorageConfigPage() {
  const { isBangla } = useTranslation();
  const config = useAdminStore((s) => s.storageConfig);
  const updateConfig = useAdminStore((s) => s.updateStorageConfig);
  const providers = useAdminStore((s) => s.storageProviders);
  const loadStorageProviders = useAdminStore((s) => s.loadStorageProviders);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadStorageProviders()
      .catch((err) => setError(err))
      .finally(() => setIsLoading(false));
  }, [loadStorageProviders]);

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'স্টোরেজ প্রোভাইডার — অ্যাডমিন' : 'Storage Providers — Admin'}</title>
      </Helmet>

      <div className="space-y-5 max-w-4xl">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'স্টোরেজ প্রোভাইডার' : 'Storage Providers'}
          </h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {isBangla
              ? 'ব্যাকএন্ডে চালু থাকা স্টোরেজ প্রোভাইডারসমূহ।'
              : 'Storage providers reported by the backend.'}
          </p>
        </div>

        <Card className="p-5 bg-secondary/5 border-secondary/25 flex items-start gap-3 text-xs text-ink-muted leading-relaxed">
          <ShieldCheck className="h-5 w-5 text-secondary shrink-0 mt-0.5" />
          <p>
            {isBangla
              ? 'সদস্যদের ব্যক্তিগত Google OAuth রিফ্রেশ টোকেন কখনোই অ্যাডমিন প্যানেলে দেখানো হয় না। প্রোভাইডার কনফিগারেশন ব্যাকএন্ড এনভায়রনমেন্ট থেকে নিয়ন্ত্রিত হয় — এখান থেকে বদলানোর কোনো API নেই।'
              : 'Member Google OAuth refresh tokens are never exposed to administrators. Provider configuration is controlled by backend environment settings; there is no API to change it here.'}
          </p>
        </Card>

        {isLoading ? (
          <LoadingState rows={2} />
        ) : error ? (
          <ErrorState
            error={error}
            onRetry={() => {
              setError(null);
              setIsLoading(true);
              loadStorageProviders()
                .catch((err) => setError(err))
                .finally(() => setIsLoading(false));
            }}
          />
        ) : providers.length === 0 ? (
          <EmptyListState
            title={isBangla ? 'কোনো প্রোভাইডার পাওয়া যায়নি' : 'No providers reported'}
          />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {providers.map((provider) => (
              <Card key={provider.id} className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-base font-bold text-ink inline-flex items-center gap-2">
                    <HardDrive className="h-4 w-4 text-secondary" />
                    {provider.name}
                  </h2>
                  {provider.isPrimary && (
                    <Badge tone="primary">{isBangla ? 'প্রাথমিক' : 'Primary'}</Badge>
                  )}
                </div>
                <div className="flex flex-wrap gap-2 text-xs">
                  <Badge tone="neutral">{provider.id}</Badge>
                  {provider.scope && <Badge tone="neutral">scope: {provider.scope}</Badge>}
                  {provider.requiresUserConnection ? (
                    <Badge tone="secondary">
                      {isBangla ? 'ইউজার কানেকশন লাগে' : 'User connection required'}
                    </Badge>
                  ) : (
                    <Badge tone={provider.configured ? 'success' : 'warning'}>
                      {provider.configured
                        ? isBangla
                          ? 'কনফিগার করা আছে'
                          : 'Configured'
                        : isBangla
                          ? 'কনফিগার করা নেই'
                          : 'Not configured'}
                    </Badge>
                  )}
                </div>
              </Card>
            ))}
          </div>
        )}

        <Card className="p-6 space-y-4 text-sm">
          <div>
            <h2 className="text-base font-bold text-ink">
              {isBangla ? 'স্থানীয় পছন্দ (শুধু এই ডিভাইসে)' : 'Local Preference (this device only)'}
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              {isBangla
                ? 'নিচের পছন্দটি সার্ভারে সংরক্ষিত হয় না; ব্যাকএন্ডে এর কোনো সেটিং নেই।'
                : 'The preference below is not saved on the server; the backend has no setting for it.'}
            </p>
          </div>
          <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-bg border border-line cursor-pointer">
            <div>
              <p className="font-semibold text-ink">
                {isBangla ? 'ফলব্যাকের আগে ইউজারের অনুমতি নিন' : 'Require user consent before fallback upload'}
              </p>
              <p className="text-xs text-ink-muted">
                {isBangla ? 'কখনোই নীরবে অন্য প্রোভাইডারে ফাইল আপলোড করা যাবে না।' : 'Never silently upload files to another storage provider.'}
              </p>
            </div>
            <input
              type="checkbox"
              checked={config.requireUserConsentForFallback}
              onChange={(e) => updateConfig({ requireUserConsentForFallback: e.target.checked })}
              className="h-4 w-4 accent-primary"
            />
          </label>
        </Card>
      </div>
    </>
  );
}
