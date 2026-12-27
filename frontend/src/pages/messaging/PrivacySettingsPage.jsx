import { useEffect } from 'react';
import { Helmet } from 'react-helmet-async';
import { ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { SettingsSubNav } from '@/components/messaging/SettingsSubNav';
import { useMessagingStore } from '@/store/useMessagingStore';
import { useTranslation } from '@/hooks/useTranslation';

export function PrivacySettingsPage() {
  const { isBangla } = useTranslation();
  const prefs = useMessagingStore((s) => s.privacyPrefs);
  const updatePrefs = useMessagingStore((s) => s.updatePrivacyPrefs);
  const loadPrivacyPrefs = useMessagingStore((s) => s.loadPrivacyPrefs);

  useEffect(() => {
    loadPrivacyPrefs().catch(() => {});
  }, [loadPrivacyPrefs]);

  const handleToggle = async (key, label) => {
    try {
      await updatePrefs({ [key]: !prefs[key] });
      toast.success(isBangla ? `${label} আপডেট হয়েছে।` : `${label} updated.`);
    } catch (error) {
      toast.error(error?.message || 'Failed.');
    }
  };

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'গোপনীয়তা সেটিংস — পাঠশালা CBS' : 'Privacy Settings — Pathshala CBS'}</title>
      </Helmet>

      <div className="space-y-5 max-w-4xl">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'গোপনীয়তা ও মেসেজিং নিরাপত্তা' : 'Privacy & Messaging Security'}
          </h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {isBangla
              ? 'অনলাইন স্ট্যাটাস, লাস্ট সিন ও রিড রিসিপ্ট আপনার ইচ্ছামতো নিয়ন্ত্রণ করুন।'
              : 'Control online presence, last seen visibility, and read receipts.'}
          </p>
        </div>

        <SettingsSubNav />

        <Card className="p-6 space-y-3 text-sm">
          {[
            [
              'showOnlineStatus',
              'অনলাইন স্ট্যাটাস দেখান',
              'Show online status',
              'অন্য সদস্যরা আপনি সক্রিয় আছেন কি না দেখতে পাবেন।',
              'Allow others to see when you are active.',
            ],
            [
              'showLastSeen',
              'সর্বশেষ সক্রিয় (Last Seen) দেখান',
              'Show last seen',
              'বন্ধ রাখলে অন্যের লাস্ট সিনও আপনি দেখতে পাবেন না।',
              'When hidden, others’ last seen will also be hidden.',
            ],
            [
              'readReceipts',
              'রিড রিসিপ্ট (ডাবল চেক)',
              'Read receipts',
              'বার্তা পড়লে প্রেরক নীল/সোনালি টিক চিহ্ন দেখতে পাবেন।',
              'Send read confirmations when viewing messages.',
            ],
          ].map(([key, bn, en, descBn, descEn]) => (
            <label
              key={key}
              className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-bg border border-line cursor-pointer"
            >
              <div>
                <p className="font-semibold text-ink">{isBangla ? bn : en}</p>
                <p className="text-xs text-ink-muted mt-0.5">{isBangla ? descBn : descEn}</p>
              </div>
              <input
                type="checkbox"
                checked={Boolean(prefs[key])}
                onChange={() => handleToggle(key, isBangla ? bn : en)}
                className="h-4 w-4 accent-primary shrink-0"
              />
            </label>
          ))}
        </Card>

        <Card className="p-5 flex items-start gap-3 text-xs text-ink-muted leading-relaxed border-secondary/25 bg-secondary/5">
          <ShieldCheck className="h-5 w-5 text-secondary shrink-0 mt-0.5" />
          <p>
            {isBangla
              ? 'ব্যক্তিগত বার্তা সাধারণ অ্যাডমিন ড্যাশবোর্ডে দেখানো হয় না। মেসেজিং আর্কিটেকচারটি ভবিষ্যৎ End-to-End Encryption (E2EE)-এর উপযোগী করে তৈরি করা হচ্ছে; E2EE এখনো স্বাধীনভাবে টেস্ট ও চালু হয়নি।'
              : 'Private message contents are never exposed in general admin dashboards. The architecture is designed for future End-to-End Encryption, though live E2EE is not yet implemented or audited.'}
          </p>
        </Card>
      </div>
    </>
  );
}
