import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Save } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Button } from '@/components/common/Button';
import { Input, Textarea } from '@/components/forms/Input';
import { ErrorState, LoadingState } from '@/components/common/QueryState';
import { useAdminStore } from '@/store/useAdminStore';
import { useTranslation } from '@/hooks/useTranslation';

const TOGGLES = [
  ['registrationOpen', 'নতুন নিবন্ধন খোলা রাখুন', 'Registration open'],
  ['memberApprovalRequired', 'নতুন সদস্যপদের জন্য অ্যাডমিন অনুমোদন বাধ্যতামূলক', 'Require admin approval for new members'],
  ['postingEnabled', 'পোস্ট করা চালু রাখুন', 'Posting enabled'],
  ['commentsEnabled', 'পোস্টে মন্তব্য ও রিপ্লাই চালু রাখুন', 'Comments enabled'],
  ['messagingEnabled', 'মেসেজিং চালু রাখুন', 'Messaging enabled'],
];

export function AdminSettingsPage() {
  const { isBangla } = useTranslation();
  const settings = useAdminStore((s) => s.communitySettings);
  const loadSettings = useAdminStore((s) => s.loadSettings);
  const updateSettings = useAdminStore((s) => s.updateCommunitySettings);
  const [form, setForm] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    loadSettings()
      .catch((err) => setError(err))
      .finally(() => setIsLoading(false));
  }, [loadSettings]);

  useEffect(() => {
    if (settings) setForm(settings);
  }, [settings]);

  const handleSave = async () => {
    if (!form) return;
    setIsSaving(true);
    try {
      await updateSettings({
        communityNameBn: form.communityNameBn || '',
        communityNameEn: form.communityNameEn || '',
        descriptionBn: form.descriptionBn || '',
        descriptionEn: form.descriptionEn || '',
        registrationOpen: Boolean(form.registrationOpen),
        memberApprovalRequired: Boolean(form.memberApprovalRequired),
        postingEnabled: Boolean(form.postingEnabled),
        commentsEnabled: Boolean(form.commentsEnabled),
        messagingEnabled: Boolean(form.messagingEnabled),
        maxPostImages: Number(form.maxPostImages) || 0,
        guidelinesUrl: form.guidelinesUrl || '',
      });
      toast.success(isBangla ? 'কমিউনিটি সেটিংস সংরক্ষিত হয়েছে।' : 'Community settings saved.');
    } catch (err) {
      toast.error(err?.message || 'Failed.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'কমিউনিটি সেটিংস — অ্যাডমিন' : 'Community Settings — Admin'}</title>
      </Helmet>

      <div className="space-y-5 max-w-4xl">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'কমিউনিটি সেটিংস' : 'Community Settings'}
          </h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {isBangla
              ? 'ব্র্যান্ড পরিচয়, সদস্যপদ অনুমোদন ও পোস্ট/মন্তব্য/মেসেজিংয়ের অনুমতি।'
              : 'Branding, membership approval, and posting/comment/messaging permissions.'}
          </p>
        </div>

        {isLoading && !form ? (
          <LoadingState rows={3} />
        ) : error && !form ? (
          <ErrorState
            error={error}
            onRetry={() => {
              setError(null);
              setIsLoading(true);
              loadSettings().catch((err) => setError(err)).finally(() => setIsLoading(false));
            }}
          />
        ) : form ? (
          <Card className="p-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                id="set-name-bn"
                label={isBangla ? 'কমিউনিটির নাম (বাংলা)' : 'Community Name (Bangla)'}
                value={form.communityNameBn || ''}
                onChange={(e) => setForm({ ...form, communityNameBn: e.target.value })}
              />
              <Input
                id="set-name-en"
                label={isBangla ? 'কমিউনিটির নাম (ইংরেজি)' : 'Community Name (English)'}
                value={form.communityNameEn || ''}
                onChange={(e) => setForm({ ...form, communityNameEn: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Textarea
                id="set-desc-bn"
                rows={2}
                label={isBangla ? 'বিবরণ (বাংলা)' : 'Description (Bangla)'}
                value={form.descriptionBn || ''}
                onChange={(e) => setForm({ ...form, descriptionBn: e.target.value })}
              />
              <Textarea
                id="set-desc-en"
                rows={2}
                label={isBangla ? 'বিবরণ (ইংরেজি)' : 'Description (English)'}
                value={form.descriptionEn || ''}
                onChange={(e) => setForm({ ...form, descriptionEn: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                id="set-guidelines"
                label={isBangla ? 'নীতিমালার URL' : 'Guidelines URL'}
                value={form.guidelinesUrl || ''}
                onChange={(e) => setForm({ ...form, guidelinesUrl: e.target.value })}
              />
              <Input
                id="set-max-images"
                type="number"
                min={0}
                max={10}
                label={isBangla ? 'পোস্টে সর্বোচ্চ ছবি' : 'Max images per post'}
                value={form.maxPostImages ?? 4}
                onChange={(e) => setForm({ ...form, maxPostImages: e.target.value })}
              />
            </div>

            <div className="space-y-3 text-sm pt-2">
              {TOGGLES.map(([key, bn, en]) => (
                <label
                  key={key}
                  className="flex items-center justify-between gap-4 p-3.5 rounded-xl bg-bg border border-line cursor-pointer"
                >
                  <span className="font-medium text-ink">{isBangla ? bn : en}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(form[key])}
                    onChange={(e) => setForm({ ...form, [key]: e.target.checked })}
                    className="h-4 w-4 accent-primary"
                  />
                </label>
              ))}
            </div>

            <div className="flex justify-end pt-2">
              <Button variant="primary" disabled={isSaving} onClick={handleSave}>
                <Save className="h-4 w-4" />
                <span>
                  {isSaving
                    ? isBangla
                      ? 'সংরক্ষণ হচ্ছে…'
                      : 'Saving…'
                    : isBangla
                      ? 'সংরক্ষণ করুন'
                      : 'Save Settings'}
                </span>
              </Button>
            </div>
          </Card>
        ) : null}
      </div>
    </>
  );
}
