import { Helmet } from 'react-helmet-async';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { useTranslation } from '@/hooks/useTranslation';

const SECTIONS = [
  {
    titleBn: '১. আমরা কী তথ্য সংগ্রহ করি',
    titleEn: '1. Information We Collect',
    descBn: 'Google OAuth দিয়ে সাইন-ইন করার সময় আপনার বেসিক পরিচয় (নাম, ইমেইল ও প্রোফাইল ছবি) এবং অনবোর্ডিংয়ে আপনার দেওয়া ইউজারনেম, বায়ো ও পাঠ্য আগ্রহ। আমরা কখনোই Google পাসওয়ার্ড সংগ্রহ করি না।',
    descEn: 'When signing in with Google, we receive basic identity details (name, verified email, profile picture) plus onboarding preferences you choose to share. We never collect Google passwords.',
  },
  {
    titleBn: '২. ব্যক্তিগত Google Drive স্টোরেজ',
    titleEn: '2. Personal Google Drive Storage',
    descBn: 'মেসেজিং মিডিয়ার জন্য আপনি চাইলে নিজের Google Drive কানেক্ট করতে পারবেন। আমরা সর্বনিম্ন প্রয়োজনীয় পারমিশন (যেমন drive.file) ব্যবহার করি এবং OAuth টোকেন ব্যাকএন্ডে এনক্রিপ্ট করে রাখা হয়। একটি গুরুত্বপূর্ণ ব্যতিক্রম: যাকে ফাইল পাঠাচ্ছেন তার Drive কানেক্ট করা না থাকলে, ফাইলটি দেখানোর জন্য আপনার Drive-এ ওই একটি ফাইলে “লিংক জানা যে কেউ দেখতে পারবে” (anyone with the link) পারমিশন চালু হতে পারে — অর্থাৎ লিংকটি কারো হাতে গেলে তিনি লগইন ছাড়াই ফাইলটি দেখতে পারবেন। মেসেজ ডিলিট, ব্লক বা আনফলো করলে এই লিংক পারমিশন তুলে নেওয়া হয়। সংবেদনশীল ফাইলের ক্ষেত্রে প্রাপকের Drive কানেক্ট আছে কিনা নিশ্চিত হয়ে পাঠান।',
    descEn: 'For messaging media, you may optionally connect your personal Google Drive using the narrowest practical scope (e.g., drive.file), and OAuth tokens are encrypted server-side. One important exception: if the person you send a file to has not connected their own Drive, showing them the file may switch on an “anyone with the link” permission for that single file in your Drive — meaning anyone who obtains the link could view it without signing in. Deleting the message, blocking, or unfollowing revokes that link permission. For sensitive files, make sure the recipient has Drive connected before sending.',
  },
  {
    titleBn: '৩. ব্যক্তিগত বার্তা ও নিরাপত্তা',
    titleEn: '3. Private Messaging & Security',
    descBn: 'আপনার ব্যক্তিগত চ্যাট সাধারণ অ্যাডমিন ড্যাশবোর্ডে দেখানো হয় না। প্রাইভেট ইমেইল ঠিকানা অন্য সদস্যদের কাছে প্রকাশ করা হয় না।',
    descEn: 'Private message contents are never exposed in general admin dashboards, and private email addresses are hidden from public member profiles.',
  },
  {
    titleBn: '৪. আপনার নিয়ন্ত্রণ ও অ্যাকাউন্ট মুছে ফেলা',
    titleEn: '4. Your Controls & Account Deletion',
    descBn: 'আপনি যেকোনো সময় প্রোফাইল প্রাইভেসি আপডেট করতে, Google Drive ডিসকানেক্ট করতে এবং অ্যাকাউন্ট ডিলিট করার অনুরোধ পাঠাতে পারবেন।',
    descEn: 'You can update privacy preferences, disconnect your Google Drive integration, or request account deletion at any time.',
  },
];

export function PrivacyPolicyPage() {
  const { isBangla } = useTranslation();

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'গোপনীয়তা নীতি — পাঠশালা CBS' : 'Privacy Policy — Pathshala CBS'}
        </title>
      </Helmet>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-8">
        <div className="space-y-3">
          <Badge tone="secondary">
            {isBangla ? 'সর্বশেষ হালনাগাদ: ডিসেম্বর ২০২৬' : 'Last updated: December 2026'}
          </Badge>
          <h1 className="text-3xl font-bold text-primary dark:text-white">
            {isBangla ? 'গোপনীয়তা নীতি' : 'Privacy Policy'}
          </h1>
          <p className="text-sm sm:text-base text-ink-muted leading-relaxed">
            {isBangla
              ? 'পাঠশালা CBS আপনার ব্যক্তিগত তথ্য ও ডেটার নিরাপত্তাকে সর্বোচ্চ গুরুত্ব দেয়।'
              : 'Pathshala CBS treats member privacy and data protection as a core priority.'}
          </p>
        </div>

        <div className="space-y-4">
          {SECTIONS.map((sec) => (
            <Card key={sec.titleEn} className="p-6 space-y-2">
              <h2 className="text-base font-semibold text-ink">
                {isBangla ? sec.titleBn : sec.titleEn}
              </h2>
              <p className="text-sm text-ink-muted leading-relaxed">
                {isBangla ? sec.descBn : sec.descEn}
              </p>
            </Card>
          ))}
        </div>
      </div>
    </>
  );
}
