import { useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { BookOpenCheck, FileText, Scale, ShieldCheck } from 'lucide-react';
import { AboutPage } from '@/pages/public/AboutPage';
import { GuidelinesPage } from '@/pages/public/GuidelinesPage';
import { PrivacyPolicyPage } from '@/pages/public/PrivacyPolicyPage';
import { TermsPage } from '@/pages/public/TermsPage';
import { useTranslation } from '@/hooks/useTranslation';
import { cn } from '@/utils/cn';

/**
 * Mandatory site content (About / Guidelines / Privacy / Terms) lives in
 * the Admin Panel. The public site now opens straight on the login page;
 * /privacy, /terms and /guidelines stay reachable by direct link only
 * because Google/Meta OAuth and the sign-up consent need those URLs.
 */
const SECTIONS = [
  { id: 'about', icon: BookOpenCheck, bn: 'সম্পর্কে', en: 'About', Page: AboutPage },
  { id: 'guidelines', icon: Scale, bn: 'নীতিমালা', en: 'Guidelines', Page: GuidelinesPage },
  { id: 'privacy', icon: ShieldCheck, bn: 'গোপনীয়তা', en: 'Privacy', Page: PrivacyPolicyPage },
  { id: 'terms', icon: FileText, bn: 'শর্তাবলি', en: 'Terms', Page: TermsPage },
];

export function AdminContentPage() {
  const { isBangla } = useTranslation();
  const [active, setActive] = useState('about');
  const ActivePage = SECTIONS.find((s) => s.id === active)?.Page || AboutPage;

  return (
    <div className="space-y-5">
      <Helmet>
        <title>{isBangla ? 'সাইট কনটেন্ট — অ্যাডমিন' : 'Site Content — Admin'}</title>
      </Helmet>
      <div>
        <h1 className="text-xl font-bold text-ink">
          {isBangla ? 'সাইট কনটেন্ট' : 'Site Content'}
        </h1>
        <p className="text-sm text-ink-muted mt-1">
          {isBangla
            ? 'সম্পর্কে, নীতিমালা, গোপনীয়তা ও শর্তাবলি — সব বাধ্যতামূলক পেজ এখন এখানেই।'
            : 'About, Guidelines, Privacy and Terms — all mandatory pages live here now.'}
        </p>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Site content sections">
        {SECTIONS.map((section) => {
          const Icon = section.icon;
          const selected = active === section.id;
          return (
            <button
              key={section.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActive(section.id)}
              className={cn(
                'inline-flex items-center gap-2 px-4 py-2.5 rounded-full text-sm font-semibold transition-colors cursor-pointer',
                selected
                  ? 'bg-primary text-white shadow-sm'
                  : 'bg-surface border border-line text-ink-muted hover:text-ink hover:bg-surface-muted'
              )}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {isBangla ? section.bn : section.en}
            </button>
          );
        })}
      </div>

      <div className="rounded-3xl border border-line bg-surface/60 px-2 py-2 sm:px-4">
        <ActivePage />
      </div>
    </div>
  );
}
