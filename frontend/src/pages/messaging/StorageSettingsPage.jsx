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
  Sparkles,
  Trash2,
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
import { storageApi } from '@/services/api';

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
  const [autoClean, setAutoClean] = useState(null);
  const [cleanBusy, setCleanBusy] = useState(false);
  const [confirmClean, setConfirmClean] = useState(false);
  const driveParamHandled = useRef(false);

  // Drive OAuth return: the callback redirects here with code+state in
  // the URL fragment (never sent to a server/log). Clear the fragment
  // immediately, then finalize while signed in — the server rejects a
  // state that belongs to a different account.
  const driveFinalizeHandled = useRef(false);
  useEffect(() => {
    if (driveFinalizeHandled.current) return;
    const fragment = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const code = fragment.get('drive_code');
    const state = fragment.get('drive_state');
    if (!code || !state) return;
    driveFinalizeHandled.current = true;
    window.history.replaceState(null, '', window.location.pathname + window.location.search);
    setIsBusy(true);
    storageApi
      .googleFinalize(code, state)
      .then(async () => {
        toast.success(
          isBangla ? 'Google Drive সফলভাবে কানেক্ট হয়েছে।' : 'Google Drive connected successfully.'
        );
        await loadStorage().catch(() => {});
      })
      .catch((err) => {
        const already = err?.code === 'DRIVE_ALREADY_CONNECTED_ELSEWHERE';
        const mismatch = err?.code === 'DRIVE_OAUTH_USER_MISMATCH';
        toast.error(
          already
            ? isBangla
              ? 'এই Google Drive অন্য একটি পাঠশালা CBS অ্যাকাউন্টে ইতিমধ্যে কানেক্ট করা আছে। অন্য Google অ্যাকাউন্ট বেছে নিন।'
              : 'This Google Drive is already connected to another Pathshala CBS account. Choose a different Google account.'
            : mismatch
              ? isBangla
                ? 'এই Drive কানেকশন অন্য অ্যাকাউন্ট থেকে শুরু হয়েছিল, তাই সম্পন্ন করা হয়নি। নিজের অ্যাকাউন্ট থেকে আবার চেষ্টা করুন।'
                : 'This Drive connection was started by a different account, so it was not completed. Start again from your own account.'
              : isBangla
                ? 'Google Drive কানেক্ট করা যায়নি। আবার চেষ্টা করুন।'
                : 'Could not connect Google Drive. Please try again.'
        );
      })
      .finally(() => setIsBusy(false));
  }, [isBangla, loadStorage]);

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

  useEffect(() => {
    storageApi.autoClean().then(setAutoClean).catch(() => {});
  }, []);

  const changeAutoClean = async (mode) => {
    setCleanBusy(true);
    try {
      setAutoClean(await storageApi.updateAutoClean(mode));
      toast.success(isBangla ? 'অটো-ক্লিন সেটিং সংরক্ষিত হয়েছে।' : 'Auto-clean setting saved.');
    } catch (err) {
      toast.error(err?.message || (isBangla ? 'সেটিং সংরক্ষণ করা যায়নি।' : 'Could not save setting.'));
    } finally { setCleanBusy(false); }
  };

  const handleCleanNow = async () => {
    setCleanBusy(true);
    try {
      const result = await storageApi.cleanNow();
      setConfirmClean(false);
      setAutoClean(await storageApi.autoClean());
      toast.success(isBangla
        ? `${result.deletedCount}টি ফাইল মুছে ফেলা হয়েছে (${formatBytes(result.freedBytes)} খালি হয়েছে)।`
        : `${result.deletedCount} file(s) deleted (${formatBytes(result.freedBytes)} freed).`);
    } catch (err) {
      toast.error(err?.message || (isBangla ? 'পরিষ্কার করা যায়নি।' : 'Could not clean files.'));
    } finally { setCleanBusy(false); }
  };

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
              <div className="flex items-start gap-3">
                <Sparkles className="h-5 w-5 text-secondary shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <h2 className="text-base font-bold text-ink">
                    {isBangla ? 'মেসেঞ্জার ফাইল অটো-ক্লিন' : 'Messenger File Auto-Clean'}
                  </h2>
                  <p className="text-xs text-ink-muted mt-1 leading-relaxed">
                    {isBangla
                      ? 'আপনার পাঠানো ছবি, ভয়েস ও ফাইল নিজের Google Drive থেকে নির্দিষ্ট সময় পর স্বয়ংক্রিয়ভাবে মুছে যাবে, যাতে Drive কখনো ভরে না যায়। লেখার মেসেজ থেকে যাবে।'
                      : 'Your sent photos, voice notes and files are automatically deleted from your own Google Drive after the chosen time, so Drive never fills up. Text messages stay.'}
                  </p>
                  {autoClean && (
                    <p className="text-xs font-medium text-ink mt-2">
                      {isBangla
                        ? `এখন আপনার ${autoClean.fileCount}টি মেসেঞ্জার ফাইল আছে (${formatBytes(autoClean.totalBytes)})`
                        : `You currently have ${autoClean.fileCount} messenger file(s) (${formatBytes(autoClean.totalBytes)})`}
                      {autoClean.lastAutoCleanAt
                        ? ` · ${isBangla ? 'শেষ পরিষ্কার: ' : 'Last cleaned: '}${formatRelativeDate(autoClean.lastAutoCleanAt, lang)}`
                        : ''}
                    </p>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label={isBangla ? 'অটো-ক্লিন' : 'Auto-clean'}>
                {[
                  { mode: 'off', bn: 'বন্ধ', en: 'Off' },
                  { mode: 'daily', bn: 'প্রতিদিন', en: 'Daily' },
                  { mode: 'weekly', bn: 'সাপ্তাহিক', en: 'Weekly' },
                ].map((opt) => (
                  <button
                    key={opt.mode}
                    type="button"
                    role="radio"
                    aria-checked={(autoClean?.mode || 'off') === opt.mode}
                    disabled={cleanBusy || !connected}
                    onClick={() => changeAutoClean(opt.mode)}
                    className={cn(
                      'rounded-xl border px-3 py-2.5 text-sm font-semibold transition disabled:opacity-50',
                      (autoClean?.mode || 'off') === opt.mode
                        ? 'bg-primary text-white border-primary'
                        : 'bg-bg text-ink border-line hover:border-primary/50'
                    )}
                  >
                    {isBangla ? opt.bn : opt.en}
                    <span className="block text-[11px] font-normal opacity-80 mt-0.5">
                      {opt.mode === 'daily'
                        ? isBangla ? '১ দিনের পুরনো ফাইল মুছবে' : 'Deletes files older than 1 day'
                        : opt.mode === 'weekly'
                          ? isBangla ? '৭ দিনের পুরনো ফাইল মুছবে' : 'Deletes files older than 7 days'
                          : isBangla ? 'কিছু মুছবে না' : 'Nothing is deleted'}
                    </span>
                  </button>
                ))}
              </div>
              <div className="rounded-xl border border-warning/35 bg-warning/10 p-3.5 text-xs text-ink-muted leading-relaxed">
                {isBangla
                  ? 'সতর্কতা: মুছে ফেলা ফাইল আর ফিরে পাওয়া যাবে না, এবং যাকে পাঠিয়েছিলেন তিনিও আর ফাইলটি দেখতে/শুনতে পারবেন না।'
                  : 'Warning: deleted files cannot be recovered, and the receiver will also lose access to them.'}
              </div>
              {!confirmClean ? (
                <Button variant="danger" size="sm" disabled={cleanBusy || !connected || !autoClean?.fileCount}
                  onClick={() => setConfirmClean(true)}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>{isBangla ? 'এখনই পরিষ্কার করুন' : 'Clean now'}</span>
                </Button>
              ) : (
                <div className="rounded-xl border border-danger/40 bg-danger/5 p-4 space-y-3">
                  <p className="text-sm font-semibold text-ink">
                    {isBangla
                      ? `আপনার সব ${autoClean?.fileCount ?? 0}টি মেসেঞ্জার ফাইল (${formatBytes(autoClean?.totalBytes)}) এখনই মুছে ফেলা হবে। নিশ্চিত তো?`
                      : `All ${autoClean?.fileCount ?? 0} of your messenger files (${formatBytes(autoClean?.totalBytes)}) will be deleted now. Are you sure?`}
                  </p>
                  <div className="flex gap-2">
                    <Button variant="danger" size="sm" disabled={cleanBusy} onClick={handleCleanNow}>
                      {isBangla ? 'হ্যাঁ, মুছে ফেলুন' : 'Yes, delete'}
                    </Button>
                    <Button variant="outline" size="sm" disabled={cleanBusy} onClick={() => setConfirmClean(false)}>
                      {isBangla ? 'বাতিল' : 'Cancel'}
                    </Button>
                  </div>
                </div>
              )}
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
