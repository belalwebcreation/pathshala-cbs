import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { motion as Motion } from 'framer-motion';
import {
  ArrowRight,
  BookOpen,
  HardDrive,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  Users,
} from 'lucide-react';
import { Button } from '@/components/common/Button';
import { Badge } from '@/components/common/Badge';
import { Card } from '@/components/common/Card';
import { useTranslation } from '@/hooks/useTranslation';
import { DISCUSSION_CATEGORIES } from '@/constants';
import { ROUTES } from '@/constants/routes';
import { useAuthStore } from '@/store/useAuthStore';

const FEATURES = [
  {
    icon: BookOpen,
    titleBn: 'বই পর্যালোচনা ও পাঠতালিকা',
    titleEn: 'Book Reviews & Reading Lists',
    descBn: 'বইয়ের রিভিউ, রেটিং এবং নিজের পাঠতালিকা (পড়ছি, পড়ব, সম্পন্ন, প্রিয়) গুছিয়ে রাখুন।',
    descEn: 'Publish thoughtful reviews, ratings, and organize your personal reading shelves.',
  },
  {
    icon: Users,
    titleBn: 'বৌদ্ধিক আড্ডা ও আলোচনা',
    titleEn: 'Literature & Deep Discussions',
    descBn: 'বাংলা, ইংরেজি ও বিশ্বসাহিত্য থেকে দর্শন, ইতিহাস ও বিজ্ঞানের গঠনমূলক আলোচনা।',
    descEn: 'Threaded conversations across Bangla, English, world literature, philosophy, and science.',
  },
  {
    icon: MessageSquare,
    titleBn: 'রিয়েল-টাইম মেসেজিং ও গ্রুপ',
    titleEn: 'Real-Time Messaging & Groups',
    descBn: 'ব্যক্তিগত ও গ্রুপ চ্যাট, মিডিয়া শেয়ারিং, রিপ্লাই, রিঅ্যাকশন ও রিড রিসিপ্ট।',
    descEn: 'Private and group chats with media sharing, replies, reactions, and read receipts.',
  },
  {
    icon: HardDrive,
    titleBn: 'ব্যক্তিগত Google Drive স্টোরেজ',
    titleEn: 'Personal Google Drive Storage',
    descBn: 'মেসেজিং মিডিয়া আপনার নিজের Google Drive-এ প্রাইভেটভাবে সংরক্ষণের নিরাপদ ব্যবস্থা।',
    descEn: 'Connect your own Google Drive for private messaging media without exposing files publicly.',
  },
];

export function HomePage() {
  const { isBangla } = useTranslation();
  const user = useAuthStore((s) => s.user);
  const isAdmin = user && user.role !== 'member';

  return (
    <>
      <Helmet>
        <title>
          {isBangla
            ? 'পাঠশালা CBS — পাঠক ও সাহিত্যপ্রেমীদের কমিউনিটি'
            : 'Pathshala CBS — Community of Readers & Literature Lovers'}
        </title>
      </Helmet>

      {/* Hero Section */}
      <section className="relative overflow-hidden border-b border-line bg-surface">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 h-80 w-80 rounded-full bg-accent/15 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 -left-20 h-96 w-96 rounded-full bg-secondary/10 blur-3xl"
        />

        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-24">
          <Motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="max-w-3xl space-y-6"
          >
            <Badge tone="accent" className="px-3 py-1 text-xs">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {isBangla
                ? 'সম্পূর্ণ বিনামূল্যে • পাঠকদের নিজস্ব কমিউনিটি'
                : 'Free Forever • A Community Built for Readers'}
            </Badge>

            <h1 className="text-3xl sm:text-5xl font-bold leading-tight tracking-tight text-primary dark:text-white">
              {isBangla ? (
                <>
                  পাঠক, চিন্তাবিদ ও সাহিত্যপ্রেমীদের{' '}
                  <span className="text-secondary dark:text-accent">স্বাধীন ডিজিটাল আড্ডা</span>
                </>
              ) : (
                <>
                  A Community of Readers, Thinkers &{' '}
                  <span className="text-secondary dark:text-accent">Literature Lovers</span>
                </>
              )}
            </h1>

            <p className="text-base sm:text-lg text-ink-muted leading-relaxed max-w-2xl">
              {isBangla
                ? 'পাঠশালা CBS হলো বই, সাহিত্য, জ্ঞানচর্চা, গভীর আলোচনা এবং নিরাপদ ব্যক্তিগত ও গ্রুপ মেসেজিংয়ের জন্য গড়ে তোলা একটি আধুনিক কমিউনিটি প্ল্যাটফর্ম।'
                : 'Pathshala CBS is the independent digital home for books, literature reviews, thoughtful discussions, and secure private or group messaging.'}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              {user ? (
                <Link to={ROUTES.FEED}>
                  <Button variant="primary" size="lg">
                    <span>{isBangla ? 'ফিডে যান' : 'Go to Feed'}</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </Button>
                </Link>
              ) : (
                <>
                  <Link to={ROUTES.REGISTER}>
                    <Button variant="primary" size="lg">
                      <span>{isBangla ? 'কমিউনিটিতে যোগ দিন' : 'Join the Community'}</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </Link>
                  <Link to={ROUTES.LOGIN}>
                    <Button variant="outline" size="lg">
                      {isBangla ? 'লগইন করুন' : 'Sign In'}
                    </Button>
                  </Link>
                </>
              )}
              {isAdmin && (
                <Link to={ROUTES.ADMIN}>
                  <Button variant="ghost" size="lg">
                    <ShieldCheck className="h-4 w-4 text-secondary" aria-hidden="true" />
                    {isBangla ? 'অ্যাডমিন প্যানেল' : 'Admin Console'}
                  </Button>
                </Link>
              )}
            </div>
          </Motion.div>
        </div>
      </section>

      {/* Core Pillars */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 space-y-10">
        <div className="max-w-2xl space-y-2">
          <h2 className="text-2xl sm:text-3xl font-bold text-ink">
            {isBangla ? 'এক প্ল্যাটফর্মে সবকিছু' : 'Everything Our Community Needs'}
          </h2>
          <p className="text-sm sm:text-base text-ink-muted">
            {isBangla
              ? 'Facebook-এর সোশ্যাল ফিড, Reddit-এর গভীর আলোচনা আর WhatsApp-এর মেসেজিং অভিজ্ঞতা — নিজস্ব ব্র্যান্ড ও গোপনীয়তার সাথে।'
              : 'Combining social discovery, structured discussions, and real-time messaging with privacy-first architecture.'}
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {FEATURES.map((item, idx) => {
            const Icon = item.icon;
            return (
              <Motion.div
                key={item.titleEn}
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.35, delay: idx * 0.06 }}
              >
                <Card className="p-6 h-full flex flex-col gap-3 hover:border-secondary/40 transition-colors">
                  <div className="h-11 w-11 rounded-2xl bg-primary/10 dark:bg-secondary/20 text-primary dark:text-accent flex items-center justify-center">
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <h3 className="text-base font-semibold text-ink">
                    {isBangla ? item.titleBn : item.titleEn}
                  </h3>
                  <p className="text-sm text-ink-muted leading-relaxed">
                    {isBangla ? item.descBn : item.descEn}
                  </p>
                </Card>
              </Motion.div>
            );
          })}
        </div>
      </section>

      {/* Discussion Categories */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-10">
        <Card className="p-6 sm:p-8 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-ink">
                {isBangla ? 'আলোচনার ক্যাটাগরিসমূহ' : 'Structured Discussion Categories'}
              </h2>
              <p className="text-sm text-ink-muted mt-1">
                {isBangla
                  ? 'আপনার পছন্দের সাহিত্য ও জ্ঞানচর্চার বিষয়ে যুক্ত হন।'
                  : 'Explore curated literary and knowledge categories.'}
              </p>
            </div>
            <Link
              to={ROUTES.DISCUSSIONS}
              className="text-sm font-semibold text-secondary hover:underline whitespace-nowrap"
            >
              {isBangla ? 'সব আলোচনা →' : 'Browse discussions →'}
            </Link>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {DISCUSSION_CATEGORIES.map((cat) => (
              <Link
                key={cat.slug}
                to={`${ROUTES.DISCUSSIONS}?category=${cat.slug}`}
                className="px-3.5 py-2 rounded-xl border border-line bg-bg text-sm font-medium text-ink hover:border-secondary hover:text-secondary transition-colors"
              >
                {isBangla ? cat.nameBn : cat.nameEn}
              </Link>
            ))}
          </div>
        </Card>
      </section>
    </>
  );
}
