import { BookOpenCheck, MessageSquareHeart, ShieldCheck, Sparkles } from 'lucide-react';
import { motion as Motion } from 'framer-motion';
import { useTranslation } from '@/hooks/useTranslation';
import { AppDownloadCard } from '@/components/common/AppDownloadCard';

/**
 * Premium split auth shell: a deep literary brand panel (desktop) beside a
 * clean glass form card. On mobile it collapses to a single centered card
 * with a compact brand header — no wasted space, no horizontal scroll.
 */
export function AuthShell({ title, subtitle, children, footer }) {
  const { isBangla } = useTranslation();

  const highlights = [
    {
      icon: BookOpenCheck,
      bn: 'বই পর্যালোচনা, পাঠতালিকা ও সাহিত্য আলোচনা',
      en: 'Book reviews, reading lists & literary threads',
    },
    {
      icon: MessageSquareHeart,
      bn: 'বন্ধুদের সঙ্গে নিরাপদ ব্যক্তিগত মেসেজিং',
      en: 'Private messaging with your reading circle',
    },
    {
      icon: ShieldCheck,
      bn: 'Google ও Facebook লগইন — পাসওয়ার্ড আমরা রাখি না',
      en: 'Google & Facebook sign-in — we never store your password',
    },
  ];

  return (
    <section className="relative flex-1 flex flex-col items-center justify-center overflow-hidden px-4 py-8 sm:px-6 sm:py-12">
      {/* Ambient background */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -top-32 -left-32 h-96 w-96 rounded-full bg-secondary/20 blur-3xl dark:bg-secondary/25" />
        <div className="absolute -bottom-40 -right-24 h-[28rem] w-[28rem] rounded-full bg-accent/20 blur-3xl dark:bg-accent/15" />
        <div className="absolute top-1/3 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-primary/10 blur-3xl dark:bg-primary/30" />
      </div>

      <Motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: 'easeOut' }}
        className="relative w-full max-w-5xl overflow-hidden rounded-[2rem] border border-line/80 bg-surface/90 shadow-2xl shadow-primary/10 backdrop-blur-xl dark:shadow-black/40 grid lg:grid-cols-[1.05fr_1fr]"
      >
        {/* Brand panel — desktop */}
        <div className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-gradient-to-br from-[#16294d] via-primary to-[#1d3a6e] p-10 text-white">
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            <div className="absolute -top-20 -right-20 h-64 w-64 rounded-full bg-accent/25 blur-3xl" />
            <div className="absolute bottom-0 left-0 h-56 w-56 rounded-full bg-secondary/40 blur-3xl" />
            <span className="absolute -bottom-10 right-4 select-none text-[11rem] font-black leading-none text-white/5">
              পা
            </span>
          </div>

          <div className="relative">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-xs font-semibold tracking-wide">
              <Sparkles className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
              {isBangla ? 'পাঠশালা CBS • মুক্ত কমিউনিটি' : 'Pathshala CBS • Open Community'}
            </span>
            <h2 className="mt-6 text-4xl font-extrabold leading-[1.15]">
              {isBangla ? (
                <>
                  পাঠকদের নিজের
                  <span className="block text-accent">ডিজিটাল আড্ডা</span>
                </>
              ) : (
                <>
                  A digital home
                  <span className="block text-accent">for readers</span>
                </>
              )}
            </h2>
            <p className="mt-4 max-w-sm text-sm leading-relaxed text-blue-100/90">
              {isBangla
                ? 'বই, ভাবনা আর বন্ধুত্ব — একই ছাদের নিচে। লগইন করলেই আপনার ফিড, আলোচনা আর মেসেজ তৈরি।'
                : 'Books, ideas and friendship under one roof. Sign in and your feed, discussions and messages are ready.'}
            </p>
          </div>

          <ul className="relative mt-10 space-y-4">
            {highlights.map((item) => {
              const Icon = item.icon;
              return (
                <li key={item.en} className="flex items-center gap-3.5">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/20 bg-white/10">
                    <Icon className="h-5 w-5 text-accent" aria-hidden="true" />
                  </span>
                  <span className="text-sm font-medium leading-snug text-blue-50">
                    {isBangla ? item.bn : item.en}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Form side */}
        <div className="p-6 sm:p-10">
          {/* Compact brand header — mobile/tablet */}
          <div className="mb-6 flex flex-col items-center text-center lg:hidden">
            <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-secondary text-2xl font-black text-white shadow-lg shadow-primary/25">
              পা
            </span>
            <p className="mt-3 text-sm font-bold tracking-wide text-ink">
              {isBangla ? 'পাঠশালা CBS' : 'Pathshala CBS'}
            </p>
            <p className="text-xs text-ink-muted">
              {isBangla ? 'পাঠকদের ডিজিটাল আড্ডা' : 'A digital home for readers'}
            </p>
          </div>

          <div className="space-y-1.5 text-center lg:text-left">
            <h1 className="text-2xl sm:text-[1.7rem] font-extrabold tracking-tight text-ink">
              {title}
            </h1>
            {subtitle && <p className="text-sm leading-relaxed text-ink-muted">{subtitle}</p>}
          </div>

          <div className="mt-7">{children}</div>

          {footer && (
            <div className="mt-7 border-t border-line/80 pt-5 text-center text-sm text-ink-muted">
              {footer}
            </div>
          )}
        </div>
      </Motion.div>

      {/* Official Android app download (hidden inside the app) */}
      <div className="relative w-full max-w-5xl">
        <AppDownloadCard />
      </div>
    </section>
  );
}
