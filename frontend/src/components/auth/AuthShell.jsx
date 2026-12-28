import { BookOpenCheck, ShieldCheck, Users } from 'lucide-react';
import { motion as Motion } from 'framer-motion';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { useTranslation } from '@/hooks/useTranslation';

export function AuthShell({ title, subtitle, children, footer }) {
  const { isBangla } = useTranslation();

  const highlights = [
    {
      icon: BookOpenCheck,
      textBn: 'বই পর্যালোচনা, পাঠতালিকা ও সাহিত্য আলোচনা',
      textEn: 'Book reviews, reading lists, and deep literary threads',
    },
    {
      icon: Users,
      textBn: 'একই মানসিকতার পাঠক ও লেখকদের সাথে যুক্ত হোন',
      textEn: 'Connect with thoughtful readers and writers',
    },
    {
      icon: ShieldCheck,
      textBn: 'Google ও Facebook লগইন নিরাপত্তা ও সম্পূর্ণ বিনামূল্যে সদস্যপদ',
      textEn: 'Google & Facebook sign-in security & completely free membership',
    },
  ];

  return (
    <section className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 sm:py-14">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left community panel */}
        <div className="hidden lg:flex lg:col-span-5 flex-col gap-6 pr-4">
          <Badge tone="accent" className="w-fit">
            {isBangla ? 'পাঠশালা CBS • মুক্ত কমিউনিটি' : 'Pathshala CBS • Open Community'}
          </Badge>
          <h2 className="text-3xl font-bold leading-snug text-primary dark:text-white">
            {isBangla
              ? 'পাঠক ও চিন্তাবিদদের স্বাধীন ডিজিটাল আড্ডায় স্বাগতম'
              : 'Welcome to our independent home for readers and thinkers'}
          </h2>
          <p className="text-sm text-ink-muted leading-relaxed">
            {isBangla
              ? 'আমরা কখনোই আপনার Google বা Facebook পাসওয়ার্ড সংগ্রহ বা সংরক্ষণ করি না। আপনার অ্যাকাউন্ট সবসময় নিরাপদ ও নিয়ন্ত্রণে থাকবে।'
              : 'We never collect or store your Google or Facebook password. Your account identity stays protected and under your control.'}
          </p>
          <ul className="space-y-3.5 pt-2">
            {highlights.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.textEn} className="flex items-start gap-3">
                  <span className="h-9 w-9 shrink-0 rounded-xl bg-primary/10 dark:bg-secondary/20 text-primary dark:text-accent flex items-center justify-center">
                    <Icon className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <span className="text-sm text-ink pt-1.5 leading-snug">
                    {isBangla ? item.textBn : item.textEn}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Right form card */}
        <Motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className="lg:col-span-7 w-full max-w-xl mx-auto"
        >
          <Card className="p-6 sm:p-8 space-y-6">
            <div className="space-y-1.5 text-center sm:text-left">
              <h1 className="text-2xl font-bold text-ink">{title}</h1>
              {subtitle && <p className="text-sm text-ink-muted">{subtitle}</p>}
            </div>

            {children}

            {footer && (
              <div className="pt-4 border-t border-line text-center text-sm text-ink-muted">
                {footer}
              </div>
            )}
          </Card>
        </Motion.div>
      </div>
    </section>
  );
}
