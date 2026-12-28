import { useEffect, useRef, useState } from 'react';
import {
  BookOpen,
  FileText,
  ImagePlus,
  Send,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Button } from '@/components/common/Button';
import { Avatar } from '@/components/common/Avatar';
import { POST_CONTENT_MAX, useFeedStore } from '@/store/useFeedStore';
import { useTranslation } from '@/hooks/useTranslation';
import { DISCUSSION_CATEGORIES } from '@/constants';
import { POST_TYPE_LABELS } from '@/utils/reactions';
import { useCategoriesQuery } from '@/hooks/useApiQueries';
import { postsApi } from '@/services/api';

export function PostComposer({ onPublished, onDraftSaved, initialDraft = null, compact = false }) {
  const { isBangla } = useTranslation();
  const currentUser = useFeedStore((s) => s.currentUser);
  const createPost = useFeedStore((s) => s.createPost);
  const saveDraft = useFeedStore((s) => s.saveDraft);
  const publishDraft = useFeedStore((s) => s.publishDraft);
  // Editing an existing draft PATCHes that post (publish or save);
  // it never POSTs a duplicate.
  const editingDraftId = initialDraft?.id || null;

  const [content, setContent] = useState(initialDraft?.content || '');
  const [postType, setPostType] = useState(initialDraft?.postType || 'general');
  const [category, setCategory] = useState(initialDraft?.category || 'bangla-sahitya');
  const [visibility, setVisibility] = useState(initialDraft?.visibility || 'public');
  const [bookTitle, setBookTitle] = useState(initialDraft?.bookMeta?.title || '');
  const [bookAuthor, setBookAuthor] = useState(initialDraft?.bookMeta?.bookAuthor || '');
  const [rating, setRating] = useState(initialDraft?.bookMeta?.rating || 5);
  // Each item: { id, url (blob preview or remote), file?, alt, uploaded? }.
  // `uploaded` caches the Cloudinary result so a retry after a failed
  // publish/draft-save never re-uploads the same file.
  const [mediaItems, setMediaItems] = useState(() =>
    (initialDraft?.media || []).map((m) => ({
      id: m.id || m.publicId || m.url,
      url: m.url,
      alt: m.alt || '',
      uploaded: m,
    }))
  );
  const blobUrlsRef = useRef(new Set());
  const [submittingAction, setSubmittingAction] = useState(null); // 'publish' | 'draft'
  const isSubmitting = submittingAction !== null;
  const [uploadProgress, setUploadProgress] = useState(null);
  const { data: apiCategories } = useCategoriesQuery();
  const categories = apiCategories?.length ? apiCategories : DISCUSSION_CATEGORIES;

  // Revoke every blob preview URL this composer created, on unmount.
  // Ref-tracked: the old closure over initial `mediaItems` (always [])
  // leaked every URL created after mount.
  useEffect(() => {
    const urls = blobUrlsRef.current;
    return () => {
      urls.forEach((url) => URL.revokeObjectURL(url));
      urls.clear();
    };
  }, []);

  const handleFilesSelected = (event) => {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    if (mediaItems.length + files.length > 4) {
      toast.error(isBangla ? 'একটি পোস্টে সর্বোচ্চ ৪টি ছবি যোগ করা যাবে।' : 'Maximum 4 images per post.');
      return;
    }

    const nextItems = [];
    for (const file of files) {
      if (!file.type.startsWith('image/')) {
        toast.error(isBangla ? 'শুধু ছবির ফাইল আপলোড করুন।' : 'Only image files are allowed.');
        continue;
      }
      if (file.size > 10 * 1024 * 1024) {
        toast.error(isBangla ? 'প্রতিটি ছবি ১০ মেগাবাইটের কম হতে হবে।' : 'Each image must be under 10 MB.');
        continue;
      }
      const url = URL.createObjectURL(file);
      blobUrlsRef.current.add(url);
      nextItems.push({
        id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        url,
        file,
        alt: file.name,
        uploaded: null,
      });
    }
    setMediaItems((prev) => [...prev, ...nextItems]);
    event.target.value = '';
  };

  const removeMedia = (id) => {
    setMediaItems((prev) => {
      const target = prev.find((m) => m.id === id);
      if (target?.url.startsWith('blob:')) {
        URL.revokeObjectURL(target.url);
        blobUrlsRef.current.delete(target.url);
      }
      return prev.filter((m) => m.id !== id);
    });
  };

  const resetForm = () => {
    setContent('');
    setBookTitle('');
    setBookAuthor('');
    setRating(5);
    blobUrlsRef.current.forEach((url) => URL.revokeObjectURL(url));
    blobUrlsRef.current.clear();
    setMediaItems([]);
  };

  /**
   * Upload only files that have no cached Cloudinary result yet, cache
   * the results on the items, and return the full media array. A retry
   * after createPost/saveDraft fails reuses the cache — no re-upload.
   */
  const ensureUploadedMedia = async () => {
    if (mediaItems.length === 0) return undefined;
    const pending = mediaItems.filter((m) => !m.uploaded && m.file);
    const freshById = {};
    if (pending.length > 0) {
      setUploadProgress(0);
      const uploaded = await postsApi.uploadMedia(
        pending.map((m) => m.file),
        setUploadProgress
      );
      pending.forEach((item, i) => {
        if (uploaded[i]) freshById[item.id] = { ...uploaded[i], alt: item.alt || '' };
      });
      setMediaItems((prev) =>
        prev.map((m) => (freshById[m.id] ? { ...m, uploaded: freshById[m.id] } : m))
      );
    }
    const media = mediaItems
      .map((m) => m.uploaded || freshById[m.id])
      .filter(Boolean);
    return media.length ? media : undefined;
  };

  const buildBookMeta = () =>
    postType === 'review' && bookTitle.trim()
      ? {
          title: bookTitle.trim(),
          bookAuthor: bookAuthor.trim() || (isBangla ? 'অজানা লেখক' : 'Unknown author'),
          rating: Number(rating),
        }
      : undefined;

  const handlePublish = async (e) => {
    e.preventDefault();
    const trimmed = content.trim();
    if (!trimmed) {
      toast.error(isBangla ? 'পোস্টের লেখা ফাঁকা রাখা যাবে না।' : 'Post content cannot be empty.');
      return;
    }

    const bookMeta = buildBookMeta();

    setSubmittingAction('publish');
    try {
      // Feed photos go to Cloudinary first; messaging files stay on Google Drive.
      const media = await ensureUploadedMedia();
      const created = editingDraftId
        ? await publishDraft(editingDraftId, {
            content: trimmed,
            postType,
            category,
            visibility,
            bookMeta,
            media: media || [],
          })
        : await createPost({
            content: trimmed,
            postType,
            category,
            visibility,
            bookMeta,
            media,
          });
      toast.success(isBangla ? 'পোস্টটি ফিডে প্রকাশিত হয়েছে।' : 'Post published to feed.');
      resetForm();
      if (onPublished) onPublished(created);
    } catch (error) {
      toast.error(
        error?.code === 'CLOUDINARY_NOT_CONFIGURED'
          ? isBangla
            ? 'ছবি আপলোড এখনো চালু হয়নি (Cloudinary সেটআপ বাকি)। ছবি সরিয়ে শুধু লেখা প্রকাশ করুন।'
            : 'Photo upload is not configured yet (Cloudinary setup pending). Remove images to publish text only.'
          : error?.message || (isBangla ? 'পোস্ট প্রকাশ করা যায়নি।' : 'Could not publish the post.')
      );
    } finally {
      setSubmittingAction(null);
      setUploadProgress(null);
    }
  };

  const handleSaveDraft = async () => {
    const trimmed = content.trim();
    if (!trimmed) {
      toast.error(isBangla ? 'ড্রাফট সেভ করতে কিছু লিখুন।' : 'Write something before saving a draft.');
      return;
    }
    setSubmittingAction('draft');
    try {
      const media = await ensureUploadedMedia();
      await saveDraft({
        draftId: editingDraftId,
        content: trimmed,
        postType,
        category,
        visibility,
        bookMeta: buildBookMeta(),
        media: editingDraftId ? media || [] : media,
      });
      toast.success(
        editingDraftId
          ? isBangla
            ? 'ড্রাফট আপডেট হয়েছে।'
            : 'Draft updated.'
          : isBangla
            ? 'পোস্টটি ড্রাফট হিসেবে সংরক্ষিত হয়েছে।'
            : 'Saved to drafts.'
      );
      resetForm();
      if (onDraftSaved) onDraftSaved();
    } catch (error) {
      toast.error(error?.message || (isBangla ? 'ড্রাফট সংরক্ষণ করা যায়নি।' : 'Could not save the draft.'));
    } finally {
      setSubmittingAction(null);
      setUploadProgress(null);
    }
  };

  return (
    <Card className="p-4 sm:p-5">
      <form onSubmit={handlePublish} className="space-y-4">
        <div className="flex items-start gap-3">
          <Avatar name={currentUser?.fullName || 'সদস্য'} src={currentUser?.avatarUrl} size="md" />
          <div className="flex-1 space-y-1">
          <textarea
            rows={compact ? 2 : 4}
            value={content}
            maxLength={POST_CONTENT_MAX}
            onChange={(e) => setContent(e.target.value)}
            placeholder={
              isBangla
                ? 'আজ কোন বই পড়ছেন, কোন আলোচনা বা ভাবনা শেয়ার করতে চান?'
                : 'Share a book review, literary thought, question, or quote...'
            }
            aria-label={isBangla ? 'নতুন পোস্ট লিখুন' : 'Create a new post'}
            className="w-full rounded-xl border border-line bg-bg p-3 text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:ring-2 focus:ring-secondary/30 resize-y"
          />
          <p
            className={`text-right text-[11px] tabular-nums ${content.length >= POST_CONTENT_MAX ? 'text-danger font-semibold' : 'text-ink-muted'}`}
            aria-live="polite"
          >
            {content.length}/{POST_CONTENT_MAX}
          </p>
          </div>
        </div>

        {/* Extra metadata for Book Review */}
        {postType === 'review' && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-accent/10 border border-accent/30">
            <input
              type="text"
              value={bookTitle}
              onChange={(e) => setBookTitle(e.target.value)}
              placeholder={isBangla ? 'বইয়ের নাম' : 'Book title'}
              className="h-9 px-3 rounded-lg border border-line bg-surface text-sm text-ink"
            />
            <input
              type="text"
              value={bookAuthor}
              onChange={(e) => setBookAuthor(e.target.value)}
              placeholder={isBangla ? 'লেখকের নাম' : 'Author'}
              className="h-9 px-3 rounded-lg border border-line bg-surface text-sm text-ink"
            />
            <select
              value={rating}
              onChange={(e) => setRating(e.target.value)}
              aria-label="Book rating"
              className="h-9 px-3 rounded-lg border border-line bg-surface text-sm text-ink"
            >
              {[5, 4, 3, 2, 1].map((n) => (
                <option key={n} value={n}>
                  {'★'.repeat(n)} ({n}/5)
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Selected image previews */}
        {mediaItems.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {mediaItems.map((item) => (
              <div key={item.id} className="relative rounded-xl overflow-hidden border border-line h-24">
                <img src={item.url} alt={item.alt} className="w-full h-full object-cover" />
                <button
                  type="button"
                  onClick={() => removeMedia(item.id)}
                  aria-label="Remove image"
                  className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-slate-900/75 text-white inline-flex items-center justify-center cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Controls toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-line">
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-line bg-surface hover:bg-surface-muted text-xs font-medium text-ink cursor-pointer">
              <ImagePlus className="h-4 w-4 text-secondary" />
              <span>{isBangla ? 'ছবি' : 'Photos'}</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,image/gif"
                multiple
                className="sr-only"
                onChange={handleFilesSelected}
              />
            </label>

            <select
              value={postType}
              onChange={(e) => setPostType(e.target.value)}
              aria-label="Post type"
              className="h-8 px-2.5 rounded-xl border border-line bg-surface text-xs font-medium text-ink"
            >
              {Object.entries(POST_TYPE_LABELS).map(([key, meta]) => (
                <option key={key} value={key}>
                  {isBangla ? meta.bn : meta.en}
                </option>
              ))}
            </select>

            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              aria-label="Category"
              className="h-8 px-2.5 rounded-xl border border-line bg-surface text-xs font-medium text-ink max-w-[160px]"
            >
              {categories.map((cat) => (
                <option key={cat.slug} value={cat.slug}>
                  {isBangla ? cat.nameBn : cat.nameEn}
                </option>
              ))}
            </select>

            <select
              value={visibility}
              onChange={(e) => setVisibility(e.target.value)}
              aria-label="Visibility"
              className="h-8 px-2.5 rounded-xl border border-line bg-surface text-xs font-medium text-ink"
            >
              <option value="public">{isBangla ? 'সবার জন্য' : 'Public'}</option>
              <option value="members">{isBangla ? 'শুধু সদস্য' : 'Members'}</option>
              <option value="followers">{isBangla ? 'অনুসারী' : 'Followers'}</option>
            </select>
          </div>

          {uploadProgress !== null && (
            <span className="text-xs text-ink-muted" role="status">
              {isBangla ? `ছবি আপলোড হচ্ছে… ${uploadProgress}%` : `Uploading photos… ${uploadProgress}%`}
            </span>
          )}
          <div className="flex items-center gap-2 ml-auto">
            {!compact && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                isLoading={submittingAction === 'draft'}
                disabled={isSubmitting}
                onClick={handleSaveDraft}
              >
                <FileText className="h-3.5 w-3.5" />
                <span>{isBangla ? 'ড্রাফট' : 'Save Draft'}</span>
              </Button>
            )}
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={submittingAction === 'publish'}
              disabled={isSubmitting}
            >
              {postType === 'review' ? (
                <BookOpen className="h-3.5 w-3.5" />
              ) : (
                <Send className="h-3.5 w-3.5" />
              )}
              <span>{isBangla ? 'প্রকাশ করুন' : 'Publish'}</span>
            </Button>
          </div>
        </div>
      </form>
    </Card>
  );
}
