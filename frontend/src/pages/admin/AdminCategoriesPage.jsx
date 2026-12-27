import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { EmptyListState, ErrorState, LoadingState } from '@/components/common/QueryState';
import { useAdminStore } from '@/store/useAdminStore';
import { useTranslation } from '@/hooks/useTranslation';

export function AdminCategoriesPage() {
  const { isBangla } = useTranslation();
  const categories = useAdminStore((s) => s.categories);
  const addCategory = useAdminStore((s) => s.addCategory);
  const toggleActive = useAdminStore((s) => s.toggleCategoryActive);
  const moveCategory = useAdminStore((s) => s.moveCategory);
  const deleteCategory = useAdminStore((s) => s.deleteCategory);
  const loadCategories = useAdminStore((s) => s.loadCategories);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadCategories()
      .catch((err) => setError(err))
      .finally(() => setIsLoading(false));
  }, [loadCategories]);

  const run = async (fn, bn, en) => {
    try {
      await fn();
      if (bn) toast.success(isBangla ? bn : en);
    } catch (err) {
      toast.error(err?.message || 'Failed.');
    }
  };

  const [nameBn, setNameBn] = useState('');
  const [nameEn, setNameEn] = useState('');

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!nameBn.trim() || !nameEn.trim()) {
      toast.error(isBangla ? 'বাংলা ও ইংরেজি নাম দুটোই লিখুন।' : 'Enter both Bangla and English names.');
      return;
    }
    const slug = nameEn
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    await run(
      () => addCategory({ nameBn: nameBn.trim(), nameEn: nameEn.trim(), slug }),
      'নতুন ক্যাটাগরি যোগ করা হয়েছে।',
      'Category added.'
    );
    setNameBn('');
    setNameEn('');
  };

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'ক্যাটাগরি ব্যবস্থাপনা — অ্যাডমিন' : 'Categories — Admin'}</title>
      </Helmet>

      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'আলোচনা ক্যাটাগরি ব্যবস্থাপনা' : 'Discussion Categories'}
          </h1>
          <p className="text-sm text-ink-muted mt-0.5">
            {isBangla
              ? 'ক্যাটাগরি যোগ, পুনর্বিন্যাস (reorder) ও সক্রিয়/নিষ্ক্রিয় করুন।'
              : 'Create, reorder, and toggle active literary categories.'}
          </p>
        </div>

        <Card className="p-4">
          <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              value={nameBn}
              onChange={(e) => setNameBn(e.target.value)}
              placeholder={isBangla ? 'বাংলা নাম (যেমন: অনুবাদ)' : 'Bangla name'}
              className="h-10 px-3 rounded-xl border border-line bg-bg text-sm text-ink"
            />
            <input
              type="text"
              value={nameEn}
              onChange={(e) => setNameEn(e.target.value)}
              placeholder={isBangla ? 'ইংরেজি নাম (e.g., Translation)' : 'English name'}
              className="h-10 px-3 rounded-xl border border-line bg-bg text-sm text-ink"
            />
            <Button type="submit" variant="primary">
              <Plus className="h-4 w-4" />
              <span>{isBangla ? 'যোগ করুন' : 'Add Category'}</span>
            </Button>
          </form>
        </Card>

        {isLoading && categories.length === 0 ? (
          <LoadingState rows={3} />
        ) : error && categories.length === 0 ? (
          <ErrorState
            error={error}
            onRetry={() => {
              setError(null);
              setIsLoading(true);
              loadCategories().catch((err) => setError(err)).finally(() => setIsLoading(false));
            }}
          />
        ) : categories.length === 0 ? (
          <EmptyListState title={isBangla ? 'কোনো ক্যাটাগরি নেই' : 'No categories yet'} />
        ) : (
        <Card className="divide-y divide-line">
          {[...categories].sort((a, b) => a.order - b.order).map((cat, idx) => (
            <div key={cat.slug} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-ink-muted">#{cat.order}</span>
                  <span className="font-semibold text-ink">{cat.nameBn}</span>
                  <span className="text-xs text-ink-muted">({cat.nameEn})</span>
                  <Badge tone={cat.active ? 'success' : 'neutral'}>
                    {cat.active ? (isBangla ? 'সক্রিয়' : 'Active') : (isBangla ? 'নিষ্ক্রিয়' : 'Inactive')}
                  </Badge>
                </div>
                <p className="text-xs text-ink-muted mt-0.5">
                  slug: {cat.slug}
                  {cat.postsCount != null &&
                    ` • ${cat.postsCount} ${isBangla ? 'টি পোস্ট' : 'posts'}`}
                </p>
              </div>

              <div className="flex items-center gap-1.5">
                <Button
                  size="icon"
                  variant="outline"
                  aria-label="Move up"
                  disabled={idx === 0}
                  onClick={() => run(() => moveCategory(cat.slug, 'up'))}
                >
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button
                  size="icon"
                  variant="outline"
                  aria-label="Move down"
                  disabled={idx === categories.length - 1}
                  onClick={() => run(() => moveCategory(cat.slug, 'down'))}
                >
                  <ArrowDown className="h-4 w-4" />
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => run(() => toggleActive(cat.slug))}
                >
                  {cat.active
                    ? isBangla
                      ? 'নিষ্ক্রিয়'
                      : 'Deactivate'
                    : isBangla
                      ? 'সক্রিয়'
                      : 'Activate'}
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label="Delete category"
                  onClick={() =>
                    run(() => deleteCategory(cat.slug), 'ক্যাটাগরি মুছে ফেলা হয়েছে।', 'Category deleted.')
                  }
                >
                  <Trash2 className="h-4 w-4 text-danger" />
                </Button>
              </div>
            </div>
          ))}
        </Card>
        )}
      </div>
    </>
  );
}
