import { useEffect, useState } from 'react';
import { Globe, ImagePlus, Lock, Pencil, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/common/Button';
import { Input, Textarea } from '@/components/forms/Input';
import { rulesLines } from '@/components/groups/communityGroupUi';
import { communityGroupsApi } from '@/services/api';
import { cn } from '@/utils/cn';

export function ModalShell({ title, icon: Icon, onClose, children, wide = false }) {
  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape') onClose?.();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'w-full max-h-[90vh] overflow-y-auto rounded-2xl border border-line bg-surface p-5 space-y-4 shadow-xl',
          wide ? 'max-w-lg' : 'max-w-md'
        )}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2">
          {Icon && (
            <span className="h-9 w-9 rounded-full bg-primary/10 text-primary inline-flex items-center justify-center">
              <Icon className="h-5 w-5" />
            </span>
          )}
          <h2 className="flex-1 text-base font-bold text-ink">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="h-8 w-8 rounded-full inline-flex items-center justify-center text-ink-muted hover:bg-surface-muted cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}


export function EditGroupModal({ group, isBangla, onClose, onSaved }) {
  const [name, setName] = useState(group.name || '');
  const [description, setDescription] = useState(group.description || '');
  const [privacy, setPrivacy] = useState(group.privacy || 'public');
  const [rules, setRules] = useState(rulesLines(group.rules).join('\n'));
  const [postApproval, setPostApproval] = useState(Boolean(group.postApproval));
  const [isSaving, setIsSaving] = useState(false);
  const [coverFile, setCoverFile] = useState(null);
  const [coverPreview, setCoverPreview] = useState(group.coverUrl || '');
  const [isUploadingCover, setIsUploadingCover] = useState(false);

  useEffect(() => () => {
    if (coverPreview?.startsWith('blob:')) URL.revokeObjectURL(coverPreview);
  }, [coverPreview]);

  const handleCoverPick = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error(isBangla ? 'ছবির ফাইল বেছে নিন।' : 'Choose an image file.');
      return;
    }
    setCoverFile(file);
    setCoverPreview(URL.createObjectURL(file));
  };

  const handleCoverUpload = async () => {
    if (!coverFile) return;
    setIsUploadingCover(true);
    try {
      const { coverUrl, group: updated } = await communityGroupsApi.uploadCover(group.slug, coverFile);
      toast.success(isBangla ? 'কভার ছবি আপডেট হয়েছে।' : 'Cover photo updated.');
      setCoverFile(null);
      if (coverUrl) setCoverPreview(coverUrl);
      onSaved?.(updated || { ...group, coverUrl });
    } catch (err) {
      toast.error(err?.message || (isBangla ? 'কভার আপলোড করা যায়নি।' : 'Could not upload the cover.'));
    } finally {
      setIsUploadingCover(false);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      toast.error(isBangla ? 'গ্রুপের নাম লিখুন।' : 'Enter a group name.');
      return;
    }
    setIsSaving(true);
    try {
      const updated = await communityGroupsApi.update(group.slug, {
        name: name.trim(),
        description: description.trim(),
        privacy,
        rules: rules.trim(),
        postApproval,
      });
      toast.success(isBangla ? 'গ্রুপ আপডেট হয়েছে।' : 'Group updated.');
      onClose?.();
      onSaved?.(updated);
    } catch (err) {
      toast.error(
        err?.message ||
          (isBangla ? 'গ্রুপ আপডেট করা যায়নি।' : 'Could not update the group.')
      );
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <ModalShell
      title={isBangla ? 'গ্রুপ সম্পাদনা করুন' : 'Edit group'}
      icon={Pencil}
      onClose={onClose}
      wide
    >
      <form onSubmit={handleSave} className="space-y-4">
        <div className="space-y-2">
          <span className="text-sm font-medium text-ink">{isBangla ? 'কভার ছবি' : 'Cover photo'}</span>
          {coverPreview ? (
            <img src={coverPreview} alt="" className="h-32 w-full rounded-xl object-cover bg-surface-muted" />
          ) : (
            <div className="h-32 w-full rounded-xl bg-surface-muted inline-flex items-center justify-center text-ink-muted">
              <ImagePlus className="h-6 w-6" />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-sm font-semibold text-ink hover:border-secondary">
              <ImagePlus className="h-4 w-4" />
              {isBangla ? 'ছবি বেছে নিন' : 'Choose image'}
              <input type="file" accept="image/*" className="hidden" onChange={handleCoverPick} />
            </label>
            {coverFile && (
              <Button type="button" size="sm" variant="primary" isLoading={isUploadingCover} onClick={handleCoverUpload}>
                {isBangla ? 'কভার আপলোড করুন' : 'Upload cover'}
              </Button>
            )}
          </div>
        </div>
        <Input
          id="edit-group-name"
          label={isBangla ? 'গ্রুপের নাম *' : 'Group name *'}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <Textarea
          id="edit-group-desc"
          rows={3}
          label={isBangla ? 'বিবরণ' : 'Description'}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-ink">
            {isBangla ? 'গোপনীয়তা' : 'Privacy'}
          </legend>
          <div className="grid grid-cols-2 gap-2">
            {[
              { value: 'public', icon: Globe, title: isBangla ? 'পাবলিক' : 'Public' },
              { value: 'private', icon: Lock, title: isBangla ? 'প্রাইভেট' : 'Private' },
            ].map((option) => {
              const Icon = option.icon;
              const active = privacy === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  onClick={() => setPrivacy(option.value)}
                  aria-pressed={active}
                  className={cn(
                    'rounded-xl border p-3 flex items-center gap-1.5 text-sm font-semibold text-ink transition-colors cursor-pointer',
                    active
                      ? 'border-primary bg-primary/5 ring-1 ring-primary/40'
                      : 'border-line hover:border-secondary'
                  )}
                >
                  <Icon className="h-4 w-4 text-primary" />
                  {option.title}
                </button>
              );
            })}
          </div>
        </fieldset>
        <Textarea
          id="edit-group-rules"
          rows={3}
          label={isBangla ? 'গ্রুপের নিয়ম' : 'Group rules'}
          hint={isBangla ? 'প্রতি লাইনে একটি করে নিয়ম লিখুন।' : 'One rule per line.'}
          value={rules}
          onChange={(e) => setRules(e.target.value)}
        />
        <label className="flex items-start gap-2.5 rounded-xl border border-line p-3 cursor-pointer hover:border-secondary transition-colors">
          <input
            type="checkbox"
            checked={postApproval}
            onChange={(e) => setPostApproval(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-primary cursor-pointer"
          />
          <span className="text-sm font-medium text-ink">
            {isBangla
              ? 'পোস্ট অনুমোদন লাগবে (মডারেটর অনুমোদনের পর পোস্ট প্রকাশিত হবে)'
              : 'Require post approval (posts appear after a moderator approves)'}
          </span>
        </label>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" onClick={onClose}>
            {isBangla ? 'বাতিল' : 'Cancel'}
          </Button>
          <Button type="submit" variant="primary" isLoading={isSaving} disabled={!name.trim()}>
            {isBangla ? 'সংরক্ষণ করুন' : 'Save changes'}
          </Button>
        </div>
      </form>
    </ModalShell>
  );
}

