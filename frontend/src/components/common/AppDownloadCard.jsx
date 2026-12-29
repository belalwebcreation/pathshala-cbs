import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Download, ShieldCheck, Smartphone, X } from 'lucide-react';
import { useTranslation } from '@/hooks/useTranslation';
import { APP_DOWNLOAD, isAndroidDevice, isNativeApp } from '@/config/appDownload';
import { ROUTES } from '@/constants/routes';

/**
 * Premium Android-app download card shown on the login/register screens
 * (the site's entry point), like the app promos on industry login pages.
 * Hidden inside the native app itself.
 */
export function AppDownloadCard() {
  const { isBangla } = useTranslation();
  if (isNativeApp()) return null;

  const { developer } = APP_DOWNLOAD;

  return (
    <div className="relative mx-auto mt-6 w-full max-w-5xl overflow-hidden rounded-[2rem] border border-line/80 bg-gradient-to-br from-[#16294d] via-primary to-[#1d3a6e] text-white shadow-2xl shadow-primary/20">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -top-16 right-10 h-48 w-48 rounded-full bg-accent/25 blur-3xl" />
        <div className="absolute -bottom-20 left-6 h-44 w-44 rounded-full bg-secondary/40 blur-3xl" />
      </div>

      <div className="relative flex flex-col items-center gap-5 p-6 text-center sm:p-8 md:flex-row md:text-left">
        <img
          src="/favicon.png"
          alt={isBangla ? 'পাঠশালা CBS অ্যাপ আইকন' : 'Pathshala CBS app icon'}
          className="h-20 w-20 shrink-0 rounded-[1.4rem] bg-white p-1.5 shadow-lg shadow-black/25"
          loading="lazy"
        />

        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-accent">
            {isBangla ? 'অফিসিয়াল Android অ্যাপ' : 'Official Android App'}
          </p>
          <h2 className="mt-1 text-xl font-extrabold leading-snug sm:text-2xl">
            {isBangla
              ? 'পাঠশালা CBS এখন আপনার ফোনে'
              : 'Pathshala CBS, now on your phone'}
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-blue-100/90">
            {isBangla
              ? 'দ্রুত ও স্মুথ অভিজ্ঞতা — ফিড, মেসেজ আর আলোচনা এক ট্যাপেই। ওয়েবসাইটের সব আপডেট অ্যাপেও অটোমেটিক পৌঁছে যাবে।'
              : 'A fast, smooth experience — feed, messages and discussions in one tap. Every website update reaches the app automatically.'}
          </p>

          <div className="mt-3 flex flex-wrap items-center justify-center gap-2 text-[11px] font-semibold md:justify-start">
            <span className="rounded-full border border-white/25 bg-white/10 px-2.5 py-1">
              v{APP_DOWNLOAD.version}
            </span>
            <span className="rounded-full border border-white/25 bg-white/10 px-2.5 py-1">
              {APP_DOWNLOAD.sizeMB} MB
            </span>
            <span className="rounded-full border border-white/25 bg-white/10 px-2.5 py-1">
              Android {APP_DOWNLOAD.minAndroid}+
            </span>
            <span className="inline-flex items-center gap-1 rounded-full border border-white/25 bg-white/10 px-2.5 py-1">
              <ShieldCheck className="h-3 w-3 text-accent" aria-hidden="true" />
              {isBangla ? 'অফিসিয়াল ও নিরাপদ' : 'Official & safe'}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 flex-col items-center gap-2">
          <a
            href={APP_DOWNLOAD.url}
            download={APP_DOWNLOAD.fileName}
            className="inline-flex items-center gap-2.5 rounded-2xl bg-accent px-6 py-3.5 text-sm font-extrabold text-[#16294d] shadow-lg shadow-black/25 transition hover:brightness-110 active:scale-[0.98]"
          >
            <Download className="h-5 w-5" aria-hidden="true" />
            {isBangla ? 'APK ডাউনলোড করুন' : 'Download APK'}
          </a>
          <Link
            to={ROUTES.DOWNLOAD}
            className="text-xs font-semibold text-blue-100/90 underline-offset-4 hover:text-white hover:underline"
          >
            {isBangla ? 'ইনস্টল গাইড ও বিস্তারিত' : 'Install guide & details'}
          </Link>
        </div>
      </div>

      <div className="relative border-t border-white/15 px-6 py-3 text-center text-[11px] text-blue-100/80 sm:px-8 md:text-left">
        {isBangla ? 'ডিজাইন ও ডেভেলপমেন্ট: ' : 'Designed & developed by '}
        <span className="font-bold text-white">{developer.name}</span>
        {' • '}
        <a
          href={developer.url}
          target="_blank"
          rel="noreferrer"
          className="font-semibold text-accent underline-offset-4 hover:underline"
        >
          {developer.brand}
        </a>
      </div>
    </div>
  );
}

/**
 * Slim smart banner for Android visitors (industry smart-app-banner
 * pattern). Dismissible for the session; never shown inside the app.
 */
export function AppSmartBanner() {
  const { isBangla } = useTranslation();
  const [dismissed, setDismissed] = useState(() => {
    try {
      return sessionStorage.getItem('app-banner-dismissed') === '1';
    } catch {
      return false;
    }
  });

  if (dismissed || isNativeApp() || !isAndroidDevice()) return null;

  const dismiss = () => {
    try {
      sessionStorage.setItem('app-banner-dismissed', '1');
    } catch {
      /* private mode: banner simply returns next visit */
    }
    setDismissed(true);
  };

  return (
    <div className="relative z-40 flex items-center gap-3 bg-gradient-to-r from-[#16294d] via-primary to-[#1d3a6e] px-4 py-2.5 text-white">
      <img
        src="/favicon.png"
        alt=""
        aria-hidden="true"
        className="h-9 w-9 shrink-0 rounded-lg bg-white p-0.5"
      />
      <div className="min-w-0 flex-1 leading-tight">
        <p className="truncate text-[13px] font-bold">
          {isBangla ? 'পাঠশালা CBS অ্যাপ' : 'Pathshala CBS App'}
        </p>
        <p className="truncate text-[11px] text-blue-100/85">
          {isBangla
            ? `Android ${APP_DOWNLOAD.minAndroid}+ • মাত্র ${APP_DOWNLOAD.sizeMB} MB • ফ্রি`
            : `Android ${APP_DOWNLOAD.minAndroid}+ • Only ${APP_DOWNLOAD.sizeMB} MB • Free`}
        </p>
      </div>
      <a
        href={APP_DOWNLOAD.url}
        download={APP_DOWNLOAD.fileName}
        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-extrabold text-[#16294d] transition hover:brightness-110 active:scale-[0.98]"
      >
        <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
        {isBangla ? 'ইনস্টল' : 'Install'}
      </a>
      <button
        type="button"
        onClick={dismiss}
        aria-label={isBangla ? 'ব্যানার বন্ধ করুন' : 'Dismiss banner'}
        className="shrink-0 rounded-full p-1 text-blue-100/80 transition hover:bg-white/10 hover:text-white"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

/** Small verified-download note reused on the download page. */
export function AppVerifiedNote() {
  const { isBangla } = useTranslation();
  return (
    <p className="inline-flex items-center gap-1.5 text-xs text-ink-muted">
      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-500" aria-hidden="true" />
      {isBangla
        ? 'শুধু এই অফিসিয়াল ওয়েবসাইট থেকেই ডাউনলোড করুন — অন্য কোথাও থেকে নয়।'
        : 'Download only from this official website — nowhere else.'}
    </p>
  );
}
