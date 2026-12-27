import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { Compass, Home } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { EmptyState } from '@/components/common/EmptyState';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';

export function NotFoundPage() {
  const { isBangla } = useTranslation();

  return (
    <>
      <Helmet>
        <title>404 — {isBangla ? 'পাঠশালা CBS' : 'Pathshala CBS'}</title>
      </Helmet>
      <div className="min-h-[70vh] flex items-center justify-center p-6">
        <EmptyState
          icon={Compass}
          title={isBangla ? 'পৃষ্ঠাটি খুঁজে পাওয়া যায়নি (404)' : 'Page Not Found (404)'}
          description={
            isBangla
              ? 'আপনি যে ঠিকানাটি খুঁজছেন সেটি হয়তো সরানো হয়েছে অথবা ভুলভাবে লেখা হয়েছে।'
              : 'The page you are looking for may have been moved or does not exist.'
          }
          className="max-w-lg w-full"
          action={
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Link to={ROUTES.HOME}>
                <Button variant="primary">
                  <Home className="h-4 w-4" aria-hidden="true" />
                  <span>{isBangla ? 'হোমে ফিরে যান' : 'Back to Home'}</span>
                </Button>
              </Link>
              <Link to={ROUTES.FEED}>
                <Button variant="outline">
                  {isBangla ? 'ফিড দেখুন' : 'Go to Feed'}
                </Button>
              </Link>
            </div>
          }
        />
      </div>
    </>
  );
}
