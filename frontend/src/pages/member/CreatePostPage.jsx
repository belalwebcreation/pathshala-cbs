import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from 'react-router-dom';
import { FileText, Pencil, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PostComposer } from '@/components/posts/PostComposer';
import { Card } from '@/components/common/Card';
import { Button } from '@/components/common/Button';
import { Badge } from '@/components/common/Badge';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { LoadingState } from '@/components/common/QueryState';
import { useFeedStore } from '@/store/useFeedStore';
import { useTranslation } from '@/hooks/useTranslation';
import { ROUTES } from '@/constants/routes';
import { formatRelativeDate } from '@/utils/cn';

export function CreatePostPage() {
  const { isBangla, lang } = useTranslation();
  const navigate = useNavigate();
  const drafts = useFeedStore((s) => s.drafts);
  const isLoadingDrafts = useFeedStore((s) => s.isLoadingDrafts);
  const loadDrafts = useFeedStore((s) => s.loadDrafts);
  const publishDraft = useFeedStore((s) => s.publishDraft);
  const deleteDraft = useFeedStore((s) => s.deleteDraft);
  const [editingDraft, setEditingDraft] = useState(null);
  const [draftToDelete, setDraftToDelete] = useState(null);
  const [isDeletingDraft, setIsDeletingDraft] = useState(false);

  // Drafts live on the backend (GET /posts?feed=drafts), not just in memory.
  useEffect(() => {
    loadDrafts().catch(() => {});
  }, [loadDrafts]);

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'নতুন পোস্ট — পাঠশালা CBS' : 'Create Post — Pathshala CBS'}
        </title>
      </Helmet>

      <div className="space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-ink">
            {isBangla ? 'নতুন পোস্ট তৈরি করুন' : 'Create a New Post'}
          </h1>
          <p className="text-sm text-ink-muted mt-1">
            {isBangla
              ? 'বইয়ের রিভিউ, দীর্ঘ আলোচনা, প্রশ্ন বা উদ্ধৃতি প্রকাশ করুন — অথবা ড্রাফট হিসেবে সংরক্ষণ করুন।'
              : 'Share book reviews, discussions, questions, or quotes — or save as a draft.'}
          </p>
        </div>

        <PostComposer
          key={editingDraft?.id || 'new'}
          initialDraft={editingDraft}
          onPublished={() => {
            // Publishing an edited draft PATCHes it to published in
            // place — there is no separate draft left to delete.
            setEditingDraft(null);
            navigate(ROUTES.FEED);
          }}
          onDraftSaved={() => setEditingDraft(null)}
        />
        {editingDraft && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-accent/40 bg-accent/10 px-3.5 py-2.5 text-sm text-ink">
            <span>{isBangla ? 'ড্রাফট সম্পাদনা করছেন — সেভ করলে এই ড্রাফটটিই আপডেট হবে, প্রকাশ করলে এটিই প্রকাশিত হবে।' : 'Editing a draft — saving updates this draft, publishing publishes it.'}</span>
            <Button size="sm" variant="ghost" onClick={() => setEditingDraft(null)}>
              {isBangla ? 'বাতিল' : 'Cancel'}
            </Button>
          </div>
        )}

        {/* Drafts section */}
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-secondary" />
            <h2 className="text-lg font-semibold text-ink">
              {isBangla ? 'সংরক্ষিত ড্রাফট' : 'Saved Drafts'}
            </h2>
            <Badge tone="neutral">{drafts.length}</Badge>
          </div>

          {isLoadingDrafts && drafts.length === 0 ? (
            <LoadingState rows={1} />
          ) : drafts.length === 0 ? (
            <Card className="p-6 text-center text-sm text-ink-muted">
              {isBangla
                ? 'কোনো ড্রাফট নেই। “ড্রাফট” বাটনে ক্লিক করে লেখা পরে প্রকাশের জন্য রাখতে পারেন।'
                : 'No drafts yet. Save a draft anytime to finish writing later.'}
            </Card>
          ) : (
            <div className="space-y-3">
              {drafts.map((draft) => (
                <Card key={draft.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <p className="text-sm text-ink line-clamp-2">{draft.content}</p>
                    <p className="text-xs text-ink-muted">
                      {formatRelativeDate(draft.updatedAt, lang)} • {draft.category}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setEditingDraft(draft);
                        window.scrollTo({ top: 0, behavior: 'smooth' });
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span>{isBangla ? 'সম্পাদনা' : 'Edit'}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={async () => {
                        try {
                          await publishDraft(draft.id);
                          toast.success(isBangla ? 'ড্রাফট প্রকাশিত হয়েছে!' : 'Draft published!');
                          navigate(ROUTES.FEED);
                        } catch (error) {
                          toast.error(error?.message || 'Publish failed.');
                        }
                      }}
                    >
                      <Send className="h-3.5 w-3.5" />
                      <span>{isBangla ? 'প্রকাশ' : 'Publish'}</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setDraftToDelete(draft)}
                      aria-label="Delete draft"
                    >
                      <Trash2 className="h-3.5 w-3.5 text-danger" />
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </section>
      </div>

      <ConfirmDialog
        open={Boolean(draftToDelete)}
        title={isBangla ? 'ড্রাফটটি মুছে ফেলবেন?' : 'Delete this draft?'}
        description={
          isBangla
            ? 'মুছে ফেললে ড্রাফটটি আর ফিরে পাওয়া যাবে না।'
            : 'This draft will be permanently deleted.'
        }
        confirmLabel={isBangla ? 'মুছে ফেলুন' : 'Delete'}
        isLoading={isDeletingDraft}
        onCancel={() => setDraftToDelete(null)}
        onConfirm={async () => {
          if (!draftToDelete) return;
          setIsDeletingDraft(true);
          try {
            await deleteDraft(draftToDelete.id);
            if (editingDraft?.id === draftToDelete.id) setEditingDraft(null);
            setDraftToDelete(null);
            toast.success(isBangla ? 'ড্রাফট মুছে ফেলা হয়েছে।' : 'Draft deleted.');
          } catch (error) {
            toast.error(error?.message || 'Delete failed.');
          } finally {
            setIsDeletingDraft(false);
          }
        }}
      />
    </>
  );
}
