import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Bookmark, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { EmptyState } from '@/components/common/EmptyState';
import { ErrorState, LoadingState } from '@/components/common/QueryState';
import { useMemberStore } from '@/store/useMemberStore';
import { useTranslation } from '@/hooks/useTranslation';
import { BOOK_GENRES } from '@/constants/onboarding';
import { cn } from '@/utils/cn';

const SHELVES = [
  { key: 'reading', bn: 'এখন পড়ছি', en: 'Currently Reading', tone: 'secondary' },
  { key: 'want', bn: 'পড়তে চাই', en: 'Want to Read', tone: 'primary' },
  { key: 'completed', bn: 'পড়া শেষ', en: 'Completed Books', tone: 'success' },
  { key: 'favorite', bn: 'প্রিয় বই', en: 'Favorite Books', tone: 'accent' },
];

export function ReadingListsPage() {
  const { isBangla } = useTranslation();
  const currentUsername = useMemberStore((s) => s.currentUsername);
  const readingLists = useMemberStore((s) => s.readingLists);
  const addItem = useMemberStore((s) => s.addReadingListItem);
  const moveItem = useMemberStore((s) => s.moveReadingListItem);
  const removeItem = useMemberStore((s) => s.removeReadingListItem);
  const loadReadingLists = useMemberStore((s) => s.loadReadingLists);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadReadingLists()
      .catch(setError)
      .finally(() => setIsLoading(false));
  }, [loadReadingLists]);

  const [activeShelf, setActiveShelf] = useState('reading');
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [genre, setGenre] = useState('novel');

  const myBooks = readingLists.filter((item) => item.ownerUsername === currentUsername);
  const shelfBooks = myBooks.filter((item) => item.shelf === activeShelf);

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!title.trim() || !author.trim()) {
      toast.error(isBangla ? 'বইয়ের নাম ও লেখক লিখুন।' : 'Enter book title and author.');
      return;
    }
    try {
      await addItem({ title: title.trim(), author: author.trim(), genre, shelf: activeShelf });
      setTitle('');
      setAuthor('');
      toast.success(isBangla ? 'পাঠতালিকায় বই যোগ করা হয়েছে।' : 'Book added to shelf.');
    } catch (err) {
      toast.error(err?.message || 'Failed.');
    }
  };

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'পাঠতালিকা — পাঠশালা CBS' : 'Reading Lists — Pathshala CBS'}</title>
      </Helmet>

      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'আমার পাঠতালিকা' : 'My Reading Lists'}
          </h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {isBangla
              ? 'পড়া বই, পছন্দের বই ও ভবিষ্যৎ পাঠের পরিকল্পনা সাজিয়ে রাখুন।'
              : 'Organize books you are reading, want to read, finished, or love.'}
          </p>
        </div>

        {/* Add Book Bar */}
        <Card className="p-4">
          <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isBangla ? 'বইয়ের নাম' : 'Book title'}
              className="h-10 px-3 rounded-xl border border-line bg-bg text-sm text-ink"
            />
            <input
              type="text"
              value={author}
              onChange={(e) => setAuthor(e.target.value)}
              placeholder={isBangla ? 'লেখকের নাম' : 'Author'}
              className="h-10 px-3 rounded-xl border border-line bg-bg text-sm text-ink"
            />
            <select
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
              aria-label="Genre"
              className="h-10 px-3 rounded-xl border border-line bg-bg text-sm text-ink"
            >
              {BOOK_GENRES.map((g) => (
                <option key={g.id} value={g.id}>
                  {isBangla ? g.labelBn : g.labelEn}
                </option>
              ))}
            </select>
            <Button type="submit" variant="primary">
              <Plus className="h-4 w-4" />
              <span>{isBangla ? 'তালিকায় যোগ করুন' : 'Add Book'}</span>
            </Button>
          </form>
        </Card>

        {/* Shelf Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {SHELVES.map((shelf) => {
            const count = myBooks.filter((b) => b.shelf === shelf.key).length;
            const active = activeShelf === shelf.key;
            return (
              <button
                key={shelf.key}
                type="button"
                onClick={() => setActiveShelf(shelf.key)}
                className={cn(
                  'px-3.5 py-2 rounded-xl text-xs sm:text-sm font-medium border whitespace-nowrap inline-flex items-center gap-2 transition-colors cursor-pointer shrink-0',
                  active
                    ? 'bg-primary text-white border-primary'
                    : 'bg-surface text-ink-muted border-line hover:text-ink'
                )}
              >
                <span>{isBangla ? shelf.bn : shelf.en}</span>
                <span
                  className={cn(
                    'px-1.5 py-0.5 rounded-full text-[11px]',
                    active ? 'bg-white/20 text-white' : 'bg-surface-muted text-ink-muted'
                  )}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {/* Books List */}
        {isLoading ? (
          <LoadingState rows={2} />
        ) : error ? (
          <ErrorState error={error} onRetry={() => loadReadingLists().catch(setError)} />
        ) : shelfBooks.length === 0 ? (
          <EmptyState
            icon={Bookmark}
            title={isBangla ? 'এই তাকে এখনো কোনো বই নেই' : 'No books on this shelf'}
            description={
              isBangla
                ? 'উপরের ফর্ম ব্যবহার করে আপনার প্রথম বই যোগ করুন।'
                : 'Use the form above to add a book to this shelf.'
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {shelfBooks.map((book) => {
              const genreMeta = BOOK_GENRES.find((g) => g.id === book.genre);
              return (
                <Card key={book.id} className="p-4 flex flex-col justify-between gap-3">
                  <div className="space-y-1">
                    {genreMeta && (
                      <Badge tone="neutral">
                        {isBangla ? genreMeta.labelBn : genreMeta.labelEn}
                      </Badge>
                    )}
                    <h2 className="text-base font-bold text-ink pt-1">{book.title}</h2>
                    <p className="text-xs text-ink-muted">{book.author}</p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-line">
                    <select
                      value={book.shelf}
                      onChange={async (e) => {
                        try {
                          await moveItem(book.id, e.target.value);
                          toast.success(isBangla ? 'তাক পরিবর্তন হয়েছে।' : 'Shelf updated.');
                        } catch (err) {
                          toast.error(err?.message || 'Failed.');
                        }
                      }}
                      aria-label="Move book shelf"
                      className="h-8 px-2.5 rounded-lg border border-line bg-bg text-xs text-ink"
                    >
                      {SHELVES.map((s) => (
                        <option key={s.key} value={s.key}>
                          {isBangla ? s.bn : s.en}
                        </option>
                      ))}
                    </select>

                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label="Remove book"
                      onClick={async () => {
                        try {
                          await removeItem(book.id);
                          toast.success(isBangla ? 'তালিকা থেকে সরানো হয়েছে।' : 'Book removed.');
                        } catch (err) {
                          toast.error(err?.message || 'Failed.');
                        }
                      }}
                    >
                      <Trash2 className="h-4 w-4 text-danger" />
                    </Button>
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
