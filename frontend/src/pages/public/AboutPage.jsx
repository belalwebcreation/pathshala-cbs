import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { BookHeart, Compass, ShieldCheck, Users } from 'lucide-react';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';

const PILLARS = [
  {
    icon: BookHeart,
    titleBn: 'পঠন ও সাহিত্যপ্রেম',
    titleEn: 'Reading Culture',
    descBn: 'বাংলা, ইংরেজি ও বিশ্বসাহিত্যের সেরা বই নিয়ে রিভিউ, উদ্ধৃতি ও অভিজ্ঞতা বিনিময়।',
    descEn: 'Celebrating Bangla, English, and world literature through reviews, quotes, and reflections.',
  },
  {
    icon: Compass,
    titleBn: 'মুক্ত ও যুক্তিবাদী আলোচনা',
    titleEn: 'Thoughtful Dialogue',
    descBn: 'দর্শন, ইতিহাস, বিজ্ঞান ও সমাজ নিয়ে শ্রদ্ধাশীল, গঠনমূলক ও গভীর আলোচনা।',
    descEn: 'Constructive, respectful, and nuanced discussions across philosophy, history, and science.',
  },
  {
    icon: Users,
    titleBn: 'কমিউনিটি বন্ধুত্ব',
    titleEn: 'Community Belonging',
    descBn: 'পাঠক, লেখক ও শিক্ষার্থীদের এক পরিবারের মতো সংযুক্ত রাখার স্বাধীন ডিজিটাল ঠিকানা।',
    descEn: 'An independent digital home connecting readers, writers, and students beyond algorithms.',
  },
  {
    icon: ShieldCheck,
    titleBn: 'গোপনীয়তা ও বিনামূল্যে ব্যবহার',
    titleEn: 'Privacy & Free Access',
    descBn: 'কোনো পেইড সাবস্ক্রিপশন নেই। Google OAuth ও ব্যক্তিগত Drive স্টোরেজের মাধ্যমে ডেটার ওপর আপনার নিয়ন্ত্রণ।',
    descEn: 'Free to use with Google OAuth security and personal Google Drive storage options for messaging media.',
  },
];

export function AboutPage() {
  const { isBangla } = useTranslation();

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'আমাদের সম্পর্কে — পাঠশালা CBS' : 'About — Pathshala CBS'}
        </title>
      </Helmet>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-12">
        <div className="space-y-4 max-w-3xl">
          <Badge tone="accent">
            {isBangla ? 'আমাদের পরিচয় ও দর্শন' : 'Our Story & Vision'}
          </Badge>
          <h1 className="text-3xl sm:text-4xl font-bold text-primary dark:text-white leading-tight">
            {isBangla
              ? 'পাঠশালা CBS — বই ও জ্ঞানচর্চার স্বাধীন ডিজিটাল ঘর'
              : 'Pathshala CBS — An Independent Home for Books & Ideas'}
          </h1>
          <p className="text-base text-ink-muted leading-relaxed">
            {isBangla
              ? 'একটি সক্রিয় Facebook সাহিত্য কমিউনিটি থেকে যাত্রা শুরু করে পাঠশালা CBS এখন নিজস্ব, বিজ্ঞাপনমুক্ত ও পাঠকবান্ধব প্ল্যাটফর্মে রূপান্তরিত হচ্ছে। এখানে অ্যালগরিদমের শোরগোল নয়, বরং ভালো বই, গভীর চিন্তা ও পারস্পরিক শ্রদ্ধাই আমাদের মূল শক্তি।'
              : 'Growing out of an active Facebook literature community, Pathshala CBS is evolving into an independent, reader-first platform centered on great books, deep discussions, and genuine friendship.'}
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {PILLARS.map((item) => {
            const Icon = item.icon;
            return (
              <Card key={item.titleEn} className="p-6 space-y-3">
                <div className="h-11 w-11 rounded-2xl bg-primary/10 dark:bg-secondary/20 text-primary dark:text-accent flex items-center justify-center">
                  <Icon className="h-5 w-5" aria-hidden="true" />
                </div>
                <h2 className="text-lg font-semibold text-ink">
                  {isBangla ? item.titleBn : item.titleEn}
                </h2>
                <p className="text-sm text-ink-muted leading-relaxed">
                  {isBangla ? item.descBn : item.descEn}
                </p>
              </Card>
            );
          })}
        </div>

        <Card className="p-6 sm:p-8 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 bg-primary text-white border-primary">
          <div className="space-y-1">
            <h2 className="text-xl font-bold">
              {isBangla ? 'পাঠশালা পরিবারে যুক্ত হতে প্রস্তুত?' : 'Ready to join Pathshala CBS?'}
            </h2>
            <p className="text-sm text-blue-100">
              {isBangla
                ? 'বিনামূল্যে Google অ্যাকাউন্ট দিয়ে সদস্য হয়ে আজই আলোচনায় অংশ নিন।'
                : 'Sign up free with Google and start sharing your reading journey.'}
            </p>
          </div>
          <Link to={ROUTES.REGISTER}>
            <Button variant="accent" size="lg">
              {isBangla ? 'সদস্য হোন' : 'Join Now'}
            </Button>
          </Link>
        </Card>
      </div>
    </>
  );
}
