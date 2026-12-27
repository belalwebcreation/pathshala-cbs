import { useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link } from 'react-router-dom';
import { BookOpen, Plus, Search, Star, X } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { Input, Textarea } from '@/components/forms/Input';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState, LoadingState } from '@/components/common/QueryState';
import { useDebounce } from '@/hooks/useDebounce';
import { useMemberStore } from '@/store/useMemberStore';
import { useTranslation } from '@/hooks/useTranslation';
import { BOOK_GENRES } from '@/constants/onboarding';
import { cn, formatRelativeDate } from '@/utils/cn';

export function BookReviewsPage() {
  const { isBangla, lang } = useTranslation();
  const reviews = useMemberStore((s) => s.bookReviews);
  const addBookReview = useMemberStore((s) => s.addBookReview);
  const loadReviews = useMemberStore((s) => s.loadReviews);
  const isLoading = useMemberStore((s) => s.isLoading);
  const error = useMemberStore((s) => s.error);

  const [query, setQuery] = useState('');
  const [genreFilter, setGenreFilter] = useState('');
  const [showForm, setShowForm] = useState(false);

  const [bookTitle, setBookTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [genre, setGenre] = useState('novel');
  const [rating, setRating] = useState(5);
  const [review, setReview] = useState('');
  const [readingExperience, setReadingExperience] = useState('');

  const debouncedQuery = useDebounce(query, 350);

  useEffect(() => {
    loadReviews({
      ...(genreFilter ? { genre: genreFilter } : {}),
      ...(debouncedQuery.trim() ? { q: debouncedQuery.trim() } : {}),
    }).catch(() => {});
  }, [genreFilter, debouncedQuery, loadReviews]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return reviews.filter((r) => {
      if (genreFilter && r.genre !== genreFilter) return false;
      if (
        q &&
        !r.bookTitle.toLowerCase().includes(q) &&
        !r.author.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [reviews, query, genreFilter]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!bookTitle.trim() || !author.trim() || !review.trim()) {
      toast.error(
        isBangla
          ? 'বইয়ের নাম, লেখক ও রিভিউয়ের লেখা আবশ্যক।'
          : 'Book title, author, and review text are required.'
      );
      return;
    }
    if (review.trim().length < 10) {
      toast.error(isBangla ? 'রিভিউ কমপক্ষে ১০ অক্ষরের হতে হবে।' : 'Review must be at least 10 characters.');
      return;
    }
    try {
      await addBookReview({
        bookTitle: bookTitle.trim(),
        author: author.trim(),
        genre,
        rating,
        review: review.trim(),
        readingExperience: readingExperience.trim(),
      });
      setBookTitle('');
      setAuthor('');
      setReview('');
      setReadingExperience('');
      setRating(5);
      setShowForm(false);
      toast.success(isBangla ? 'বই পর্যালোচনা প্রকাশিত হয়েছে!' : 'Book review published!');
    } catch (err) {
      toast.error(err?.message || (isBangla ? 'রিভিউ প্রকাশ করা যায়নি।' : 'Could not publish the review.'));
    }
  };

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'বই পর্যালোচনা — পাঠশালা CBS' : 'Book Reviews — Pathshala CBS'}</title>
      </Helmet>

      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-ink">
              {isBangla ? 'বই পর্যালোচনা' : 'Book Reviews'}
            </h1>
            <p className="text-sm text-ink-muted mt-0.5">
              {isBangla
                ? 'সদস্যদের পঠিত বইয়ের অভিজ্ঞতা, বিশ্লেষণ ও রেটিং পড়ুন।'
                : 'Read member reviews, ratings, and reading reflections.'}
            </p>
          </div>

          <Button
            variant={showForm ? 'outline' : 'primary'}
            size="sm"
            onClick={() => setShowForm((v) => !v)}
          >
            {showForm ? <X className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
            <span>
              {showForm
                ? isBangla
                  ? 'বন্ধ করুন'
                  : 'Close'
                : isBangla
                  ? 'রিভিউ লিখুন'
                  : 'Write Review'}
            </span>
          </Button>
        </div>

        {/* Publish Review Form */}
        {showForm && (
          <Card className="p-5 space-y-4 border-accent/40">
            <h2 className="text-base font-semibold text-ink">
              {isBangla ? 'নতুন বই পর্যালোচনা প্রকাশ করুন' : 'Publish a Book Review'}
            </h2>
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Input
                  id="rev-title"
                  label={isBangla ? 'বইয়ের নাম *' : 'Book title *'}
                  value={bookTitle}
                  onChange={(e) => setBookTitle(e.target.value)}
                />
                <Input
                  id="rev-author"
                  label={isBangla ? 'লেখকের নাম *' : 'Author *'}
                  value={author}
                  onChange={(e) => setAuthor(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label htmlFor="rev-genre" className="block text-sm font-medium text-ink">
                    {isBangla ? 'বইয়ের ধারা' : 'Genre'}
                  </label>
                  <select
                    id="rev-genre"
                    value={genre}
                    onChange={(e) => setGenre(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-line bg-surface text-sm text-ink"
                  >
                    {BOOK_GENRES.map((g) => (
                      <option key={g.id} value={g.id}>
                        {isBangla ? g.labelBn : g.labelEn}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <p className="text-sm font-medium text-ink">
                    {isBangla ? 'রেটিং' : 'Rating'}
                  </p>
                  <div className="flex items-center gap-1.5 h-11">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setRating(n)}
                        aria-label={`${n} stars`}
                        className="p-1 cursor-pointer"
                      >
                        <Star
                          className={cn(
                            'h-6 w-6 transition-colors',
                            n <= rating ? 'text-amber-500 fill-current' : 'text-slate-300 dark:text-slate-600'
                          )}
                        />
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <Textarea
                id="rev-body"
                rows={4}
                label={isBangla ? 'পর্যালোচনা *' : 'Review *'}
                value={review}
                onChange={(e) => setReview(e.target.value)}
                placeholder={
                  isBangla
                    ? 'বইটির ভাষা, চরিত্র, ভাবনা ও ভালো লাগার দিক লিখুন...'
                    : 'Share your critical thoughts and takeaways...'
                }
              />

              <Input
                id="rev-exp"
                label={isBangla ? 'পড়ার অভিজ্ঞতা (ঐচ্ছিক)' : 'Reading experience (optional)'}
                value={readingExperience}
                onChange={(e) => setReadingExperience(e.target.value)}
                placeholder={
                  isBangla
                    ? 'যেমন: কতদিনে পড়েছেন বা কোন পরিবেশে পড়েছেন'
                    : 'e.g., Finished over a quiet weekend'
                }
              />

              <div className="flex justify-end gap-2">
                <Button type="button" variant="outline" onClick={() => setShowForm(false)}>
                  {isBangla ? 'বাতিল' : 'Cancel'}
                </Button>
                <Button type="submit" variant="accent">
                  {isBangla ? 'প্রকাশ করুন' : 'Publish Review'}
                </Button>
              </div>
            </form>
          </Card>
        )}

        {/* Filter bar */}
        <Card className="p-4 flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-ink-muted" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isBangla ? 'বই বা লেখক খুঁজুন...' : 'Search book title or author...'}
              className="w-full h-10 pl-9 pr-3 rounded-xl border border-line bg-bg text-sm text-ink"
            />
          </div>
          <select
            value={genreFilter}
            onChange={(e) => setGenreFilter(e.target.value)}
            aria-label="Filter by genre"
            className="h-10 px-3 rounded-xl border border-line bg-bg text-sm text-ink sm:w-48"
          >
            <option value="">{isBangla ? 'সব ধারা' : 'All genres'}</option>
            {BOOK_GENRES.map((g) => (
              <option key={g.id} value={g.id}>
                {isBangla ? g.labelBn : g.labelEn}
              </option>
            ))}
          </select>
        </Card>

        {/* Reviews Grid */}
        {isLoading && reviews.length === 0 ? (
          <LoadingState />
        ) : error && reviews.length === 0 ? (
          <ErrorState error={error} onRetry={() => loadReviews().catch(() => {})} />
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={BookOpen}
            title={isBangla ? 'কোনো রিভিউ পাওয়া যায়নি' : 'No reviews found'}
          />
        ) : (
          <div className="grid grid-cols-1 gap-4">
            {filtered.map((rev) => {
              const genreMeta = BOOK_GENRES.find((g) => g.id === rev.genre);
              return (
                <Card key={rev.id} className="p-5 flex flex-col sm:flex-row gap-5">
                  {rev.coverUrl && (
                    <img
                      src={rev.coverUrl}
                      alt={rev.bookTitle}
                      loading="lazy"
                      className="w-full sm:w-28 h-40 sm:h-36 rounded-xl object-cover border border-line shrink-0"
                    />
                  )}
                  <div className="flex-1 min-w-0 space-y-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <h2 className="text-lg font-bold text-ink">{rev.bookTitle}</h2>
                        <p className="text-xs text-ink-muted">{rev.author}</p>
                      </div>
                      <div className="inline-flex items-center gap-0.5 text-amber-500">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star
                            key={i}
                            className={cn(
                              'h-4 w-4',
                              i < rev.rating ? 'fill-current' : 'opacity-30'
                            )}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
                      {genreMeta && (
                        <Badge tone="secondary">
                          {isBangla ? genreMeta.labelBn : genreMeta.labelEn}
                        </Badge>
                      )}
                      <span>
                        {isBangla ? 'রিভিউ: ' : 'By '}
                        <Link
                          to={`/members/${rev.reviewerUsername}`}
                          className="font-semibold text-ink hover:text-secondary"
                        >
                          {rev.reviewerName}
                        </Link>
                      </span>
                      <span>• {formatRelativeDate(rev.createdAt, lang)}</span>
                    </div>

                    <p className="text-sm text-ink leading-relaxed">{rev.review}</p>
                    {rev.readingExperience && (
                      <p className="text-xs text-ink-muted italic border-l-2 border-accent pl-3">
                        {rev.readingExperience}
                      </p>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
