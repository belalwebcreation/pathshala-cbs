import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';

const RULES = [
  {
    titleBn: '১. পারস্পরিক শ্রদ্ধা ও শালীনতা',
    titleEn: '1. Respect & Civility',
    descBn: 'মতপার্থক্য থাকা স্বাভাবিক। যুক্তি ও শালীন ভাষায় আলোচনা করুন; ব্যক্তিগত আক্রমণ, অপমান বা বিদ্বেষমূলক বক্তব্য কঠোরভাবে নিষিদ্ধ।',
    descEn: 'Disagree with ideas, never attack people. Harassment, slurs, and personal abuse are strictly prohibited.',
  },
  {
    titleBn: '২. মৌলিক লেখা ও ক্রেডিট প্রদান',
    titleEn: '2. Originality & Proper Credit',
    descBn: 'অন্যের লেখা, উদ্ধৃতি বা বইয়ের রিভিউ শেয়ার করলে লেখক ও উৎসের নাম স্পষ্টভাবে উল্লেখ করুন। কপিরাইট লঙ্ঘন বা পাইরেটেড বইয়ের লিংক শেয়ার করবেন না।',
    descEn: 'Credit authors and sources when quoting or sharing content. Do not share pirated books or copyright-infringing files.',
  },
  {
    titleBn: '৩. স্প্যাম ও অপ্রাসঙ্গিক প্রচারণা নিষিদ্ধ',
    titleEn: '3. No Spam or Unsolicited Promotion',
    descBn: 'কমিউনিটিকে বিজ্ঞাপনের জায়গা বানাবেন না। অপ্রাসঙ্গিক লিংক, ভুয়া তথ্য বা বারবার একই প্রচারণা মডারেশনের আওতায় পড়বে।',
    descEn: 'Keep the feed focused on literature and knowledge. Spam, misinformation, and repeated promotions will be removed.',
  },
  {
    titleBn: '৪. ব্যক্তিগত গোপনীয়তা রক্ষা',
    titleEn: '4. Protect Personal Privacy',
    descBn: 'অন্য কোনো সদস্যের ব্যক্তিগত তথ্য, ফোন নম্বর, ঠিকানা বা প্রাইভেট মেসেজ অনুমতি ছাড়া প্রকাশ করবেন না।',
    descEn: 'Never share another member’s private details, contact info, or private messages without explicit consent.',
  },
  {
    titleBn: '৫. রিপোর্ট ও মডারেশন নীতি',
    titleEn: '5. Reporting & Moderation',
    descBn: 'কোনো পোস্ট বা মন্তব্য নীতিমালা ভঙ্গ করলে সরাসরি রিপোর্ট করুন। মডারেশন টিম সতর্কতা, পোস্ট অপসারণ বা প্রয়োজনে অ্যাকাউন্ট স্থগিত করতে পারে।',
    descEn: 'Report rule violations using built-in tools. Moderators may issue warnings, remove content, or suspend accounts when needed.',
  },
];

export function GuidelinesPage() {
  const { isBangla } = useTranslation();

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'কমিউনিটি নীতিমালা — পাঠশালা CBS' : 'Community Guidelines — Pathshala CBS'}
        </title>
      </Helmet>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-8">
        <div className="space-y-3">
          <Badge tone="primary">
            {isBangla ? 'সবার জন্য নিরাপদ পাঠ-পরিবেশ' : 'Safe Reading Environment'}
          </Badge>
          <h1 className="text-3xl font-bold text-primary dark:text-white">
            {isBangla ? 'কমিউনিটি নীতিমালা' : 'Community Guidelines'}
          </h1>
          <p className="text-sm sm:text-base text-ink-muted leading-relaxed">
            {isBangla
              ? 'পাঠশালা CBS-এ অংশগ্রহণ করার মাধ্যমে সকল সদস্য নিচের নিয়মাবলি মেনে চলতে সম্মত হন।'
              : 'By participating in Pathshala CBS, every member agrees to uphold these core standards.'}
          </p>
        </div>

        <div className="space-y-4">
          {RULES.map((rule) => (
            <Card key={rule.titleEn} className="p-5 sm:p-6 flex items-start gap-4">
              <CheckCircle2
                className="h-5 w-5 text-success shrink-0 mt-0.5"
                aria-hidden="true"
              />
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-ink">
                  {isBangla ? rule.titleBn : rule.titleEn}
                </h2>
                <p className="text-sm text-ink-muted leading-relaxed">
                  {isBangla ? rule.descBn : rule.descEn}
                </p>
              </div>
            </Card>
          ))}
        </div>

        <Card className="p-5 sm:p-6 border-warning/40 bg-warning/10 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="h-5 w-5 text-warning shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-sm text-ink leading-relaxed">
              {isBangla
                ? 'প্রথমবার অ্যাকাউন্ট খোলার সময় অনবোর্ডিং ধাপে এই নীতিমালায় সম্মতি দিতে হবে।'
                : 'Members confirm acceptance of these guidelines during first-time onboarding.'}
            </p>
          </div>
          <Link to={ROUTES.REGISTER} className="shrink-0">
            <Button variant="primary" size="sm">
              {isBangla ? 'যোগ দিন' : 'Join Now'}
            </Button>
          </Link>
        </Card>
      </div>
    </>
  );
}
