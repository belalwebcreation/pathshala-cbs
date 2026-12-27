import { Helmet } from 'react-helmet-async';
import { useEffect } from 'react';
import { Lock } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { useAdminStore } from '@/store/useAdminStore';
import { useTranslation } from '@/hooks/useTranslation';

const ALL_FORMATS = ['jpeg', 'png', 'webp', 'mp4', 'webm', 'mp3', 'm4a', 'wav', 'ogg', 'pdf', 'docx', 'xlsx', 'pptx', 'txt'];

export function AdminMessagingConfigPage() {
  const { isBangla } = useTranslation();
  const config = useAdminStore((s) => s.messagingConfig);
  const updateConfig = useAdminStore((s) => s.updateMessagingConfig);
  const loadSettings = useAdminStore((s) => s.loadSettings);

  useEffect(() => {
    loadSettings().catch(() => {});
  }, [loadSettings]);

  const handleMessagingToggle = async (enabled) => {
    try {
      await updateConfig({ messagingEnabled: enabled });
      toast.success(
        enabled
          ? isBangla
            ? 'মেসেজিং চালু করা হয়েছে।'
            : 'Messaging enabled.'
          : isBangla
            ? 'মেসেজিং বন্ধ করা হয়েছে।'
            : 'Messaging disabled.'
      );
    } catch (err) {
      toast.error(err?.message || 'Failed.');
    }
  };

  const toggleFormat = (fmt) => {
    const exists = config.allowedFormats.includes(fmt);
    updateConfig({
      allowedFormats: exists
        ? config.allowedFormats.filter((f) => f !== fmt)
        : [...config.allowedFormats, fmt],
    });
  };

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'মেসেজিং কনফিগ — অ্যাডমিন' : 'Messaging Config — Admin'}</title>
      </Helmet>

      <div className="space-y-5 max-w-4xl">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'মেসেজিং কনফিগারেশন' : 'Messaging Configuration'}
          </h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {isBangla
              ? 'মেসেজিং চালু/বন্ধ সার্ভারে সংরক্ষিত হয়; বাকি পছন্দগুলো শুধু এই ডিভাইসে থাকে।'
              : 'The messaging on/off switch is saved on the server; the other preferences stay on this device.'}
          </p>
        </div>

        <Card className="p-5 bg-secondary/5 border-secondary/25 flex items-start gap-3 text-xs text-ink-muted leading-relaxed">
          <Lock className="h-5 w-5 text-secondary shrink-0 mt-0.5" />
          <p>
            {isBangla
              ? 'গোপনীয়তা সুরক্ষা: এই প্যানেলে কোনো সদস্যের ব্যক্তিগত বার্তার বিষয়বস্তু স্বয়ংক্রিয়ভাবে প্রদর্শিত হয় না।'
              : 'Privacy guard: Administrators do not automatically receive access to private message contents.'}
          </p>
        </Card>

        <Card className="p-6 space-y-5 text-sm">
          <label className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-bg border border-line cursor-pointer">
            <div>
              <p className="font-semibold text-ink">
                {isBangla ? 'মেসেজিং চালু রাখুন' : 'Enable Messaging Platform'}
              </p>
              <p className="text-xs text-ink-muted">
                {isBangla ? 'বন্ধ করলে নতুন ব্যক্তিগত ও গ্রুপ বার্তা পাঠানো স্থগিত থাকবে।' : 'Disable to pause new messages during maintenance.'}
              </p>
            </div>
            <input
              type="checkbox"
              checked={config.messagingEnabled}
              onChange={(e) => handleMessagingToggle(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label htmlFor="grp-perm" className="block font-medium text-ink">
                {isBangla ? 'গ্রুপ তৈরির অনুমতি' : 'Who can create groups'}
              </label>
              <select
                id="grp-perm"
                value={config.groupCreationAllowed}
                onChange={(e) => updateConfig({ groupCreationAllowed: e.target.value })}
                className="w-full h-10 px-3 rounded-xl border border-line bg-bg text-ink"
              >
                <option value="all_active_members">{isBangla ? 'সব সক্রিয় সদস্য' : 'All active members'}</option>
                <option value="admins_only">{isBangla ? 'শুধু অ্যাডমিন ও মডারেটর' : 'Admins & moderators only'}</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="max-file" className="block font-medium text-ink">
                {isBangla ? 'সর্বোচ্চ ফাইল সাইজ (MB)' : 'Max file size (MB)'}
              </label>
              <input
                id="max-file"
                type="number"
                min={1}
                max={100}
                value={config.maxFileSizeMB}
                onChange={(e) => updateConfig({ maxFileSizeMB: Number(e.target.value) || 25 })}
                className="w-full h-10 px-3 rounded-xl border border-line bg-bg text-ink"
              />
            </div>
          </div>

          <div className="space-y-2">
            <p className="font-medium text-ink">
              {isBangla ? 'অনুমোদিত মিডিয়া ফরম্যাট' : 'Permitted media formats'}
            </p>
            <div className="flex flex-wrap gap-2">
              {ALL_FORMATS.map((fmt) => {
                const active = config.allowedFormats.includes(fmt);
                return (
                  <button
                    key={fmt}
                    type="button"
                    onClick={() => toggleFormat(fmt)}
                    className={`px-3 py-1 rounded-full text-xs font-semibold border cursor-pointer uppercase ${
                      active
                        ? 'bg-primary text-white border-primary'
                        : 'bg-surface text-ink-muted border-line'
                    }`}
                  >
                    {fmt}
                  </button>
                );
              })}
            </div>
          </div>

          <p className="text-xs text-ink-muted pt-2">
            {isBangla
              ? 'গ্রুপ অনুমতি, ফাইল সাইজ ও ফরম্যাটের কোনো ব্যাকএন্ড সেটিং নেই — এগুলো এই ডিভাইসের স্থানীয় পছন্দ মাত্র।'
              : 'Group permission, file size, and format choices have no backend setting yet — they are local preferences on this device only.'}
          </p>
        </Card>
      </div>
    </>
  );
}
