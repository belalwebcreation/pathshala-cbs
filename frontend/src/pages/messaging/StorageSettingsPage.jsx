import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  HardDrive,
  Lock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { SettingsSubNav } from '@/components/messaging/SettingsSubNav';
import { ErrorState, LoadingState } from '@/components/common/QueryState';
import { useMessagingStore } from '@/store/useMessagingStore';
import { useTranslation } from '@/hooks/useTranslation';
import { cn, formatRelativeDate } from '@/utils/cn';

function formatBytes(bytes) {
  if (bytes === null || bytes === undefined) return '—';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = Number(bytes);
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 ? value.toFixed(0) : value.toFixed(1)} ${units[unit]}`;
}

/**
 * Real Google Drive storage status from the backend
 * (GET /storage/google/status plus connect/disconnect endpoints).
 * The backend reports total quota only — no per-type breakdown exists,
 * so none is shown.
 */
export function StorageSettingsPage() {
  const { isBangla, lang } = useTranslation();
  const storage = useMessagingStore((s) => s.storage);
  const loadStorage = useMessagingStore((s) => s.loadStorage);
  const connectStorage = useMessagingStore((s) => s.connectStorage);
  const disconnectStorage = useMessagingStore((s) => s.disconnectStorage);
  const updateStorage = useMessagingStore((s) => s.updateStoragePreview);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isBusy, setIsBusy] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const driveParamHandled = useRef(false);

  useEffect(() => {
    const drive = searchParams.get('drive');
    if (!drive || driveParamHandled.current) return;
    driveParamHandled.current = true;
    if (drive === 'connected') {
      toast.success(
        isBangla ? 'Google Drive সফলভাবে কানেক্ট হয়েছে।' : 'Google Drive connected successfully.'
      );
    } else if (drive === 'already_connected') {
      toast.error(
        isBangla
          ? 'এই Google Drive অন্য একটি পাঠশালা CBS অ্যাকাউন্টে ইতিমধ্যে কানেক্ট করা আছে। অন্য Google অ্যাকাউন্ট বেছে নিন।'
          : 'This Google Drive is already connected to another Pathshala CBS account. Choose a different Google account.'
      );
    } else if (drive === 'error') {
      toast.error(
        isBangla
          ? 'Google Drive কানেক্ট করা যায়নি। আবার চেষ্টা করুন।'
          : 'Could not connect Google Drive. Please try again.'
      );
    }
    const next = new URLSearchParams(searchParams);
    next.delete('drive');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams, isBangla]);

  useEffect(() => {
    loadStorage()
      .catch((err) => setError(err))
      .finally(() => setIsLoading(false));
  }, [loadStorage]);

  const retry = () => {
    setIsLoading(true);
    setError(null);
    loadStorage()
      .catch((err) => setError(err))
      .finally(() => setIsLoading(false));
  };

  const handleConnect = async () => {
    setIsBusy(true);
    try {
      await connectStorage();
    } catch (err) {
      toast.error(err?.message || (isBangla ? 'কানেক্ট করা যায়নি।' : 'Could not connect.'));
      setIsBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setIsBusy(true);
    try {
      await disconnectStorage();
      toast.success(
        isBangla
          ? 'Google Drive ডিসকানেক্ট করা হয়েছে। আগের মেসেজ ইতিহাস সংরক্ষিত থাকবে।'
          : 'Google Drive disconnected. Existing message history stays preserved.'
      );
    } catch (err) {
      toast.error(err?.message || (isBangla ? 'ডিসকানেক্ট করা যায়নি।' : 'Could not disconnect.'));
    } finally {
      setIsBusy(false);
    }
  };

  const connected = Boolean(storage?.connected);
  const quotaUsed = storage?.quotaUsedBytes;
  const quotaLimit = storage?.quotaLimitBytes;
  const usedPercent =
    connected && quotaLimit > 0 ? Math.min(100, ((quotaUsed || 0) / quotaLimit) * 100) : 0;

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'Google Drive স্টোরেজ — পাঠশালা CBS' : 'Google Drive Storage — Pathshala CBS'}
        </title>
      </Helmet>

      <div className="space-y-5 max-w-4xl">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'স্টোরেজ ও ডেটা' : 'Storage & Data'}
          </h1>
          <p className="text-sm text-ink-muted">
            {isBangla
              ? 'মেসেজিং মিডিয়া আপনার ব্যক্তিগত Google Drive-এ প্রাইভেটভাবে সংরক্ষিত থাকে; সার্ভার শুধু মেটাডেটা রাখে।'
              : 'Messaging media is stored privately in your personal Google Drive while the server holds only metadata.'}
          </p>
        </div>

        <SettingsSubNav />

        {isLoading ? (
          <LoadingState rows={2} />
        ) : error && !storage ? (
          <ErrorState error={error} onRetry={retry} />
        ) : (
          <>
            <Card className="p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-4">
                  <div
                    className={cn(
                      'h-12 w-12 shrink-0 rounded-2xl flex items-center justify-center',
                      connected
                        ? 'bg-success/15 text-success'
                        : 'bg-warning/15 text-amber-700 dark:text-amber-300'
                    )}
                  >
                    {connected ? (
                      <HardDrive className="h-6 w-6" aria-hidden="true" />
                    ) : (
                      <CloudOff className="h-6 w-6" aria-hidden="true" />
                    )}
                  </div>
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold text-ink">Google Drive</h2>
                      <Badge tone={connected ? 'success' : 'warning'}>
                        {connected
                          ? isBangla
                            ? 'সংযুক্ত'
                            : 'Connected'
                          : isBangla
                            ? 'সংযুক্ত নয়'
                            : 'Not Connected'}
                      </Badge>
                      {storage?.scope && <Badge tone="neutral">scope: {storage.scope}</Badge>}
                    </div>
                    <p className="text-sm text-ink-muted">
                      {connected
                        ? `${storage.accountEmailHint ? `${storage.accountEmailHint} · ` : ''}${isBangla ? 'সর্বশেষ যাচাই: ' : 'Last checked: '}${formatRelativeDate(storage.lastSyncAt, lang)}`
                        : isBangla
                          ? 'ছবি, ভিডিও, অডিও ও ডকুমেন্ট পাঠাতে আপনার ব্যক্তিগত Google Drive কানেক্ট করুন।'
                          : 'Connect your personal Google Drive to send photos, videos, voice notes, and documents.'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {connected && (
                    <Button variant="outline" size="sm" onClick={retry}>
                      <RefreshCw className="h-4 w-4" aria-hidden="true" />
                      <span>{isBangla ? 'স্ট্যাটাস রিফ্রেশ' : 'Refresh Status'}</span>
                    </Button>
                  )}
                  <Button
                    variant={connected ? 'danger' : 'primary'}
                    size="sm"
                    disabled={isBusy}
                    onClick={connected ? handleDisconnect : handleConnect}
                  >
                    {connected
                      ? isBangla
                        ? 'ডিসকানেক্ট'
                        : 'Disconnect'
                      : isBangla
                        ? 'Google Drive কানেক্ট করুন'
                        : 'Connect Google Drive'}
                  </Button>
                </div>
              </div>
              <div className="rounded-xl border border-secondary/25 bg-secondary/5 p-3.5 flex items-start gap-2.5 text-xs text-ink-muted leading-relaxed">
                <ShieldCheck className="h-4 w-4 text-secondary shrink-0 mt-0.5" aria-hidden="true" />
                <p>
                  {isBangla
                    ? 'আমরা শুধু drive.file স্কোপ ব্যবহার করি, কোনো ফাইল ডিফল্টভাবে পাবলিক হয় না, এবং OAuth টোকেন কখনো ব্রাউজারে সেভ করা হয় না।'
                    : 'We use the narrowest practical scope (drive.file), never make files public by default, and never expose OAuth tokens to frontend JS.'}
                </p>
              </div>
            </Card>

            <Card className="p-6 space-y-4">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-ink">
                    {isBangla ? 'স্টোরেজ কোটা' : 'Storage Quota'}
                  </h2>
                  <p className="text-xs text-ink-muted mt-0.5">
                    {connected
                      ? isBangla
                        ? `${formatBytes(quotaUsed)} ব্যবহৃত (${formatBytes(quotaLimit)} এর মধ্যে ${usedPercent.toFixed(1)}%)`
                        : `${formatBytes(quotaUsed)} used of ${formatBytes(quotaLimit)} (${usedPercent.toFixed(1)}%)`
                      : isBangla
                        ? 'আসল কোটা দেখতে Google Drive কানেক্ট করুন।'
                        : 'Connect Google Drive to see your real quota.'}
                  </p>
                </div>
                {storage?.maxFileSizeMB ? (
                  <Badge tone="primary">
                    {isBangla
                      ? `সর্বোচ্চ ফাইল সাইজ: ${storage.maxFileSizeMB} MB`
                      : `Max file: ${storage.maxFileSizeMB} MB`}
                  </Badge>
                ) : null}
              </div>
              <div
                className="h-4 w-full rounded-full bg-surface-muted overflow-hidden border border-line"
                role="progressbar"
                aria-valuenow={Math.round(usedPercent)}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={isBangla ? 'ব্যবহৃত স্টোরেজ' : 'Used storage'}
              >
                <div
                  className="h-full bg-secondary rounded-full transition-all"
                  style={{ width: `${usedPercent}%` }}
                />
              </div>
              <p className="text-xs text-ink-muted">
                {isBangla
                  ? 'ফাইলের ধরন অনুযায়ী আলাদা হিসাব ব্যাকএন্ড দেয় না, তাই এখানে শুধু মোট কোটা দেখানো হচ্ছে।'
                  : 'The backend does not report a per-file-type breakdown, so only the total quota is shown.'}
              </p>
            </Card>

            <Card className="p-6 space-y-4">
              <h2 className="text-base font-bold text-ink">
                {isBangla ? 'ব্যাকআপ ও ফলব্যাক পছন্দ' : 'Backup & Fallback Preferences'}
              </h2>
              <p className="text-xs text-ink-muted">
                {isBangla
                  ? 'এই দুটি পছন্দ এই ডিভাইসেই সংরক্ষিত থাকে; ব্যাকএন্ডে এখনো এদের কোনো সেটিং নেই।'
                  : 'These two preferences are kept on this device only; the backend has no setting for them yet.'}
              </p>
              <div className="space-y-3 text-sm">
                <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-bg border border-line cursor-pointer">
                  <div>
                    <p className="font-medium text-ink">
                      {isBangla ? 'স্বয়ংক্রিয় মিডিয়া সিঙ্ক' : 'Auto-sync media metadata'}
                    </p>
                    <p className="text-xs text-ink-muted mt-0.5">
                      {isBangla
                        ? 'আপলোড সফল না হওয়া পর্যন্ত মেসেজ “Sent” দেখায় না।'
                        : 'Messages are never marked sent until the upload succeeds.'}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(storage?.autoBackupEnabled)}
                    onChange={(e) => updateStorage({ autoBackupEnabled: e.target.checked })}
                    className="h-4 w-4 accent-primary shrink-0"
                  />
                </label>
                <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl bg-bg border border-line cursor-pointer">
                  <div>
                    <p className="font-medium text-ink">
                      {isBangla
                        ? 'অনুমোদিত বিকল্প স্টোরেজে ফলব্যাক'
                        : 'Allow fallback provider if Drive fails'}
                    </p>
                    <p className="text-xs text-ink-muted mt-0.5">
                      {isBangla
                        ? 'চালু থাকলেও আপনাকে না জানিয়ে কখনোই অন্য প্রোভাইডারে ফাইল আপলোড করা হবে না।'
                        : 'Even when enabled, files are never silently uploaded elsewhere without informing you.'}
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={Boolean(storage?.fallbackAllowed)}
                    onChange={(e) => updateStorage({ fallbackAllowed: e.target.checked })}
                    className="h-4 w-4 accent-primary shrink-0"
                  />
                </label>
              </div>
            </Card>
          </>
        )}

        <Card className="p-5 border-warning/35 bg-warning/10 space-y-2.5 text-xs text-ink leading-relaxed">
          <div className="flex items-center gap-2 font-semibold text-sm">
            <AlertTriangle className="h-4 w-4 text-warning shrink-0" aria-hidden="true" />
            <span>
              {isBangla ? 'গুরুত্বপূর্ণ সীমাবদ্ধতা ও নিরাপত্তা তথ্য' : 'Important Drive Notes'}
            </span>
          </div>
          <ul className="space-y-1.5 pl-5 list-disc text-ink-muted">
            <li className="flex items-start gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-success shrink-0 mt-0.5" />
              <span>
                {isBangla
                  ? 'Google Drive-এর নিজস্ব সীমা ও API কোটা প্রযোজ্য; আনলিমিটেড স্টোরেজ নয়।'
                  : 'Standard Google Drive storage limits and API quotas apply (not unlimited).'}
              </span>
            </li>
            <li className="flex items-start gap-1.5">
              <Lock className="h-3.5 w-3.5 text-secondary shrink-0 mt-0.5" />
              <span>
                {isBangla
                  ? 'একটি মেসেজ মুছলে অন্য মেসেজে ব্যবহৃত শেয়ার্ড Drive ফাইল স্বয়ংক্রিয়ভাবে মুছবে না।'
                  : 'Deleting a message does not delete a Drive file still referenced by other messages.'}
              </span>
            </li>
          </ul>
        </Card>
      </div>
    </>
  );
}
