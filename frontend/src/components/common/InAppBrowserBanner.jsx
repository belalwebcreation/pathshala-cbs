import { useState } from 'react';
import { Check, Copy, ExternalLink, X } from 'lucide-react';
import { useTranslation } from '@/hooks/useTranslation';

const DISMISS_KEY = 'pathshala-inapp-banner-dismissed';

/** Facebook / Messenger / Instagram in-app webviews. */
function isInAppBrowser(ua = navigator.userAgent || '') {
  return /FBAN|FBAV|FB_IAB|FBIOS|FB4A|Messenger|Instagram/i.test(ua);
}

/**
 * Shown only inside FB/Messenger/Instagram webviews, where the site may
 * not render or log in properly. Suggests opening in a real browser and
 * offers copy-link. Dismissible for the session.
 */
export function InAppBrowserBanner() {
  const { isBangla } = useTranslation();
  const [dismissed, setDismissed] = useState(
    () => sessionStorage.getItem(DISMISS_KEY) === '1' || !isInAppBrowser()
  );
  const [copied, setCopied] = useState(false);

  if (dismissed) return null;

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
    } catch {
      const input = document.createElement('input');
      input.value = window.location.href;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      input.remove();
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const dismiss = () => {
    sessionStorage.setItem(DISMISS_KEY, '1');
    setDismissed(true);
  };

  return (
    <div
      role="banner"
      className="sticky top-0 z-[60] bg-[#1877F2] text-white px-4 py-2.5 flex items-center gap-3 text-sm"
    >
      <ExternalLink className="h-4 w-4 shrink-0" aria-hidden="true" />
      <p className="flex-1 leading-snug">
        {isBangla
          ? 'ভালো অভিজ্ঞতার জন্য browser-এ খুলুন — উপরের ⋯ মেনু থেকে “Open in browser” বেছে নিন, অথবা link copy করে Chrome-এ বসান।'
          : 'For the best experience, open in your browser — use the ⋯ menu “Open in browser”, or copy the link into Chrome.'}
      </p>
      <button
        type="button"
        onClick={copyLink}
        className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-white/20 hover:bg-white/30 px-3 py-1.5 text-xs font-semibold cursor-pointer"
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        {copied ? (isBangla ? 'Copy হয়েছে' : 'Copied') : isBangla ? 'Link copy করুন' : 'Copy link'}
      </button>
      <button
        type="button"
        onClick={dismiss}
        aria-label={isBangla ? 'বন্ধ করুন' : 'Dismiss'}
        className="shrink-0 h-7 w-7 inline-flex items-center justify-center rounded-lg hover:bg-white/20 cursor-pointer"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
