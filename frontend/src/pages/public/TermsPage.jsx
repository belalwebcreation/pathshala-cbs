import { Helmet } from 'react-helmet-async';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { useTranslation } from '@/hooks/useTranslation';

const TERMS = [
  {
    titleBn: '১. বিনামূল্যে সদস্যপদ',
    titleEn: '1. Free Membership',
    descBn: 'পাঠশালা CBS-এর প্রাথমিক প্ল্যাটফর্ম সম্পূর্ণ বিনামূল্যে ব্যবহারযোগ্য। কোনো বাধ্যতামূলক সাবস্ক্রিপশন বা পেমেন্ট ফিচার নেই।',
    descEn: 'The core Pathshala CBS platform is free to use with no paid subscriptions or membership fees.',
  },
  {
    titleBn: '২. সদস্যপদের অবস্থা ও অনুমোদন',
    titleEn: '2. Membership Status & Approval',
    descBn: 'কমিউনিটির সেটিংস অনুযায়ী নতুন সদস্যপদ সরাসরি সক্রিয় হতে পারে অথবা অ্যাডমিন অনুমোদনের অপেক্ষায় (Pending Approval) থাকতে পারে।',
    descEn: 'Depending on community settings, new accounts may become active immediately or require admin approval.',
  },
  {
    titleBn: '৩. ব্যবহারকারীর দায়বদ্ধতা',
    titleEn: '3. Content Responsibility',
    descBn: 'আপনার প্রকাশিত পোস্ট, বই রিভিউ, মন্তব্য ও মেসেজের জন্য আপনি নিজেই দায়ী থাকবেন। কপিরাইট ও বাংলাদেশের প্রচলিত আইন মেনে চলুন।',
    descEn: 'You remain responsible for the content you publish or share, including respecting copyrights and applicable laws.',
  },
  {
    titleBn: '৪. মডারেশন ও অ্যাকাউন্ট ব্যবস্থা',
    titleEn: '4. Moderation Actions',
    descBn: 'নীতিমালা ভঙ্গ করলে মডারেশন টিম কন্টেন্ট সরানো, সতর্কতা, সাময়িক সাসপেনশন বা স্থায়ী নিষেধাজ্ঞার ব্যবস্থা নিতে পারে।',
    descEn: 'Violations of community guidelines may result in content removal, warnings, temporary suspension, or permanent bans.',
  },
];

export function TermsPage() {
  const { isBangla } = useTranslation();

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'ব্যবহারের শর্তাবলী — পাঠশালা CBS' : 'Terms of Service — Pathshala CBS'}
        </title>
      </Helmet>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-8">
        <div className="space-y-3">
          <Badge tone="secondary">
            {isBangla ? 'সর্বশেষ হালনাগাদ: ডিসেম্বর ২০২৬' : 'Last updated: December 2026'}
          </Badge>
          <h1 className="text-3xl font-bold text-primary dark:text-white">
            {isBangla ? 'ব্যবহারের শর্তাবলী' : 'Terms of Service'}
          </h1>
          <p className="text-sm sm:text-base text-ink-muted leading-relaxed">
            {isBangla
              ? 'পাঠশালা CBS ব্যবহার করার আগে নিচের শর্তাবলি মনোযোগ দিয়ে পড়ে নিন।'
              : 'Please read these terms carefully before using Pathshala CBS.'}
          </p>
        </div>

        <div className="space-y-4">
          {TERMS.map((term) => (
            <Card key={term.titleEn} className="p-6 space-y-2">
              <h2 className="text-base font-semibold text-ink">
                {isBangla ? term.titleBn : term.titleEn}
              </h2>
              <p className="text-sm text-ink-muted leading-relaxed">
                {isBangla ? term.descBn : term.descEn}
              </p>
            </Card>
          ))}
        </div>
      </div>
    </>
  );
}
