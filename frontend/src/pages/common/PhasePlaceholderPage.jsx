import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { ArrowLeft, Layers } from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { EmptyState } from '@/components/common/EmptyState';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';

export function PhasePlaceholderPage({
  titleBn,
  titleEn,
  descriptionBn,
  descriptionEn,
  phase,
  backTo = ROUTES.FEED,
}) {
  const { isBangla } = useTranslation();
  const title = isBangla ? titleBn : titleEn;
  const description = isBangla ? descriptionBn : descriptionEn;

  return (
    <>
      <Helmet>
        <title>
          {title} — {isBangla ? 'পাঠশালা CBS' : 'Pathshala CBS'}
        </title>
      </Helmet>

      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-ink">{title}</h1>
            {description && (
              <p className="text-sm text-ink-muted mt-1">{description}</p>
            )}
          </div>
          <Badge tone="primary">Phase {phase}</Badge>
        </div>

        <EmptyState
          icon={Layers}
          badge={
            <Badge tone="accent">
              {isBangla
                ? `পরবর্তী ধাপে তৈরি হবে (Phase ${phase})`
                : `Scheduled for Phase ${phase}`}
            </Badge>
          }
          title={
            isBangla
              ? 'রাউট ও লেআউট প্রস্তুত আছে'
              : 'Route & Layout Ready'
          }
          description={
            isBangla
              ? 'Phase 1 ফাউন্ডেশনে এই পেজের নেভিগেশন ও রেসপন্সিভ শেল সম্পন্ন হয়েছে। অনুমোদনের পর নির্ধারিত ফেজে সম্পূর্ণ কার্যকর ফিচার ও API যুক্ত করা হবে।'
              : 'Navigation, routing, and responsive layout shell are configured in Phase 1. Full interactive UI and API integration will be added in its assigned phase.'
          }
          action={
            <Link to={backTo}>
              <Button variant="outline" size="sm">
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>{isBangla ? 'ফিরে যান' : 'Go back'}</span>
              </Button>
            </Link>
          }
        />
      </div>
    </>
  );
}
