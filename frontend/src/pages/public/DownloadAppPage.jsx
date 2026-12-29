import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import {
  BadgeCheck,
  BookOpenCheck,
  Download,
  MessageSquareHeart,
  MousePointerClick,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Smartphone,
  Zap,
} from 'lucide-react';
import { useTranslation } from '@/hooks/useTranslation';
import { APP_DOWNLOAD, isNativeApp } from '@/config/appDownload';
import { AppVerifiedNote } from '@/components/common/AppDownloadCard';
import { ROUTES } from '@/constants/routes';

/**
 * Official app download page (/download) — the shareable link for the
 * Android APK, with install guide, version details and developer credit.
 */
export function DownloadAppPage() {
  const { isBangla } = useTranslation();
  const { developer } = APP_DOWNLOAD;
  const native = isNativeApp();

  const features = [
    {
      icon: Zap,
      bn: 'দ্রুত ও স্মুথ — কম দামের ফোনেও ঝামেলাহীন',
      en: 'Fast & smooth — even on budget phones',
    },
    {
      icon: BookOpenCheck,
      bn: 'ফিড, বই পর্যালোচনা, পাঠতালিকা ও গ্রুপ আলোচনা',
      en: 'Feed, book reviews, reading lists & group discussions',
    },
    {
      icon: MessageSquareHeart,
      bn: 'বন্ধুদের সঙ্গে ব্যক্তিগত মেসেজিং ও ভয়েস মেসেজ',
      en: 'Private messaging & voice messages with friends',
    },
    {
      icon: RefreshCw,
      bn: 'ওয়েবসাইটের আপডেট অ্যাপে অটোমেটিক পৌঁছে যায়',
      en: 'Website updates reach the app automatically',
    },
  ];

  const steps = [
    {
      icon: Download,
      bn: 'উপরের বাটনে ট্যাপ করে APK ফাইলটি ডাউনলোড করুন।',
      en: 'Tap the button above to download the APK file.',
    },
    {
      icon: MousePointerClick,
      bn: 'ডাউনলোড শেষে ফাইলটিতে ট্যাপ করুন। ফোন অনুমতি চাইলে "Install anyway" / "Allow" দিন — এটি অফিসিয়াল অ্যাপ।',
      en: 'Tap the downloaded file. If your phone asks, choose "Install anyway" / "Allow" — this is the official app.',
    },
    {
      icon: Settings2,
      bn: 'প্রথমবার ব্রাউজার থেকে ইনস্টলের অনুমতি চাইতে পারে: Settings → Allow from this source চালু করে আবার চেষ্টা করুন।',
      en: 'First time, your phone may ask to allow installs from the browser: enable Settings → Allow from this source, then retry.',
    },
    {
      icon: Smartphone,
      bn: 'ইনস্টল শেষে "পাঠশালা CBS" অ্যাপ খুলে আপনার অ্যাকাউন্টে লগইন করুন।',
      en: 'Open the "পাঠশালা CBS" app and sign in with your account.',
    },
  ];

  const details = [
    { label: isBangla ? 'অ্যাপের নাম' : 'App name', value: 'পাঠশালা CBS' },
    { label: isBangla ? 'সংস্করণ' : 'Version', value: `v${APP_DOWNLOAD.version}` },
    { label: isBangla ? 'ফাইলের আকার' : 'File size', value: `${APP_DOWNLOAD.sizeMB} MB` },
    {
      label: isBangla ? 'প্রয়োজনীয় Android' : 'Requires Android',
      value: `${APP_DOWNLOAD.minAndroid} ${isBangla ? 'বা তার বেশি' : 'or newer'}`,
    },
    { label: isBangla ? 'মূল্য' : 'Price', value: isBangla ? 'সম্পূর্ণ ফ্রি' : 'Completely free' },
    { label: isBangla ? 'প্রকাশের তারিখ' : 'Released', value: APP_DOWNLOAD.releasedAt },
  ];

  return (
    <section className="mx-auto w-full max-w-4xl px-4 py-10 sm:px-6 sm:py-14">
      <Helmet>
        <title>
          {isBangla
            ? 'পাঠশালা CBS Android অ্যাপ ডাউনলোড'
            : 'Download Pathshala CBS Android App'}
        </title>
        <meta
          name="description"
          content={
            isBangla
              ? 'পাঠশালা CBS-এর অফিসিয়াল Android অ্যাপ (APK) ডাউনলোড করুন — ফ্রি, মাত্র ২.৮ MB, Android 6.0+ সব ফোনে চলবে।'
              : 'Download the official Pathshala CBS Android app (APK) — free, only 2.8 MB, works on Android 6.0 and newer phones.'
          }
        />
      </Helmet>

      {/* Hero */}
      <div className="relative overflow-hidden rounded-[2rem] border border-line/80 bg-gradient-to-br from-[#16294d] via-primary to-[#1d3a6e] px-6 py-10 text-center text-white shadow-2xl shadow-primary/20 sm:px-10">
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          <div className="absolute -top-20 right-8 h-56 w-56 rounded-full bg-accent/25 blur-3xl" />
          <div className="absolute -bottom-24 left-4 h-52 w-52 rounded-full bg-secondary/40 blur-3xl" />
        </div>
        <div className="relative flex flex-col items-center">
          <img
            src="/favicon.png"
            alt={isBangla ? 'পাঠশালা CBS অ্যাপ আইকন' : 'Pathshala CBS app icon'}
            className="h-24 w-24 rounded-[1.6rem] bg-white p-2 shadow-xl shadow-black/30"
          />
          <p className="mt-5 inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/10 px-3 py-1 text-xs font-bold tracking-wide">
            <BadgeCheck className="h-3.5 w-3.5 text-accent" aria-hidden="true" />
            {isBangla ? 'অফিসিয়াল Android অ্যাপ' : 'Official Android App'}
          </p>
          <h1 className="mt-3 text-3xl font-extrabold leading-tight sm:text-4xl">
            {isBangla ? 'পাঠশালা CBS অ্যাপ' : 'Pathshala CBS App'}
          </h1>
          <p className="mt-2 max-w-md text-sm leading-relaxed text-blue-100/90">
            {isBangla
              ? 'পাঠকদের ডিজিটাল আড্ডা এখন আপনার ফোনের হোম স্ক্রিনে — এক ট্যাপেই ফিড, মেসেজ আর আলোচনা।'
              : 'Your digital home for readers, now on your home screen — feed, messages and discussions in one tap.'}
          </p>

          {native ? (
            <p className="mt-6 rounded-2xl border border-white/25 bg-white/10 px-5 py-3 text-sm font-semibold">
              {isBangla
                ? 'আপনি ইতিমধ্যে অ্যাপটি ব্যবহার করছেন ✓'
                : 'You are already using the app ✓'}
            </p>
          ) : (
            <a
              href={APP_DOWNLOAD.url}
              download={APP_DOWNLOAD.fileName}
              className="mt-6 inline-flex items-center gap-2.5 rounded-2xl bg-accent px-7 py-4 text-base font-extrabold text-[#16294d] shadow-lg shadow-black/25 transition hover:brightness-110 active:scale-[0.98]"
            >
              <Download className="h-5 w-5" aria-hidden="true" />
              {isBangla ? 'APK ডাউনলোড করুন' : 'Download APK'}
              <span className="text-xs font-bold opacity-75">
                v{APP_DOWNLOAD.version} • {APP_DOWNLOAD.sizeMB} MB
              </span>
            </a>
          )}

          <div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-[11px] font-semibold">
            <span className="rounded-full border border-white/25 bg-white/10 px-2.5 py-1">
              Android {APP_DOWNLOAD.minAndroid}+
            </span>
            <span className="rounded-full border border-white/25 bg-white/10 px-2.5 py-1">
              {isBangla ? 'সম্পূর্ণ ফ্রি' : 'Completely free'}
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-white/25 bg-white/10 px-2.5 py-1">
              <ShieldCheck className="h-3 w-3 text-accent" aria-hidden="true" />
              {isBangla ? 'অফিসিয়াল ও নিরাপদ' : 'Official & safe'}
            </span>
          </div>
        </div>
      </div>

      <div className="mt-4 text-center">
        <AppVerifiedNote />
      </div>

      {/* Features */}
      <div className="mt-10 grid gap-3 sm:grid-cols-2">
        {features.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.en}
              className="flex items-start gap-3.5 rounded-3xl border border-line/80 bg-surface/90 p-5"
            >
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary dark:bg-primary/25 dark:text-accent">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
              <p className="text-sm font-medium leading-relaxed text-ink">
                {isBangla ? item.bn : item.en}
              </p>
            </div>
          );
        })}
      </div>

      {/* Install guide */}
      <h2 className="mt-12 text-xl font-extrabold text-ink">
        {isBangla ? 'কীভাবে ইনস্টল করবেন' : 'How to install'}
      </h2>
      <ol className="mt-4 space-y-3">
        {steps.map((step, index) => {
          const Icon = step.icon;
          return (
            <li
              key={step.en}
              className="flex items-start gap-4 rounded-3xl border border-line/80 bg-surface/90 p-5"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-primary to-secondary text-sm font-extrabold text-white">
                {index + 1}
              </span>
              <p className="flex-1 text-sm leading-relaxed text-ink">
                {isBangla ? step.bn : step.en}
              </p>
              <Icon className="mt-0.5 h-5 w-5 shrink-0 text-ink-muted" aria-hidden="true" />
            </li>
          );
        })}
      </ol>

      {/* Version details */}
      <h2 className="mt-12 text-xl font-extrabold text-ink">
        {isBangla ? 'অ্যাপের তথ্য' : 'App details'}
      </h2>
      <dl className="mt-4 overflow-hidden rounded-3xl border border-line/80 bg-surface/90">
        {details.map((row, index) => (
          <div
            key={row.label}
            className={`flex items-center justify-between gap-4 px-5 py-3.5 text-sm ${
              index > 0 ? 'border-t border-line/70' : ''
            }`}
          >
            <dt className="text-ink-muted">{row.label}</dt>
            <dd className="font-semibold text-ink">{row.value}</dd>
          </div>
        ))}
        <div className="border-t border-line/70 px-5 py-3.5">
          <dt className="text-sm text-ink-muted">SHA-256</dt>
          <dd className="mt-1 break-all font-mono text-[11px] leading-relaxed text-ink-muted">
            {APP_DOWNLOAD.sha256}
          </dd>
        </div>
      </dl>

      {/* Developer credit */}
      <div className="mt-10 rounded-3xl border border-line/80 bg-surface/90 p-6 text-center">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-ink-muted">
          {isBangla ? 'ডিজাইন ও ডেভেলপমেন্ট' : 'Designed & Developed by'}
        </p>
        <p className="mt-2 text-lg font-extrabold text-ink">{developer.name}</p>
        <a
          href={developer.url}
          target="_blank"
          rel="noreferrer"
          className="mt-0.5 inline-block text-sm font-bold text-primary underline-offset-4 hover:underline dark:text-accent"
        >
          {developer.brand}
        </a>
        <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-ink-muted">
          {isBangla
            ? 'পাঠশালা CBS ওয়েবসাইট ও Android অ্যাপ — সম্পূর্ণ সিস্টেমটি তৈরি করেছেন বেলাল হোসাইন।'
            : 'The complete Pathshala CBS system — website and Android app — was built by Belal Hossain.'}
        </p>
        <p className="mt-4 text-xs text-ink-muted">
          <Link to={ROUTES.LOGIN} className="font-semibold underline-offset-4 hover:underline">
            {isBangla ? 'ওয়েবসাইটে লগইন করুন' : 'Sign in on the website'}
          </Link>
        </p>
      </div>
    </section>
  );
}
