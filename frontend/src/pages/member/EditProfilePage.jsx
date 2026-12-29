import { useEffect, useMemo, useRef, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, Camera, ImagePlus, Save, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Avatar } from '@/components/common/Avatar';
import { Button } from '@/components/common/Button';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Input, Textarea } from '@/components/forms/Input';
import { useMemberStore } from '@/store/useMemberStore';
import { useAuthStore } from '@/store/useAuthStore';
import { usersApi } from '@/services/api';
import { useTranslation } from '@/hooks/useTranslation';
import { useDebounce } from '@/hooks/useDebounce';
import { BOOK_GENRES, READING_INTERESTS } from '@/constants/onboarding';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';

const USERNAME_RE = /^[a-zA-Z0-9._-]+$/;

function makeEditProfileSchema(isBangla) {
  const t = (bn, en) => (isBangla ? bn : en);
  return z.object({
    fullName: z
      .string()
      .trim()
      .min(2, t('পূর্ণ নাম কমপক্ষে ২ অক্ষরের হতে হবে', 'Full name must be at least 2 characters'))
      .max(80, t('পূর্ণ নাম সর্বোচ্চ ৮০ অক্ষরের হতে পারে', 'Full name can be at most 80 characters')),
    username: z
      .string()
      .trim()
      .min(3, t('ইউজারনেম কমপক্ষে ৩ অক্ষরের হতে হবে', 'Username must be at least 3 characters'))
      .max(30, t('ইউজারনেম সর্বোচ্চ ৩০ অক্ষরের হতে পারে', 'Username can be at most 30 characters'))
      .regex(
        USERNAME_RE,
        t(
          'শুধু ইংরেজি অক্ষর, সংখ্যা, ডট, আন্ডারস্কোর ও হাইফেন ব্যবহার করা যাবে',
          'Only letters, numbers, dots, underscores and hyphens are allowed'
        )
      ),
    bio: z
      .string()
      .trim()
      .max(240, t('বায়ো সর্বোচ্চ ২৪০ অক্ষরের হতে পারে', 'Bio can be at most 240 characters'))
      .optional()
      .default(''),
    location: z
      .string()
      .trim()
      .max(80, t('অবস্থান সর্বোচ্চ ৮০ অক্ষরের হতে পারে', 'Location can be at most 80 characters'))
      .optional()
      .default(''),
    interests: z
      .array(z.string())
      .min(1, t('কমপক্ষে ১টি আগ্রহ নির্বাচন করুন', 'Select at least 1 reading interest')),
    favoriteGenres: z
      .array(z.string())
      .min(1, t('কমপক্ষে ১টি বইয়ের ধারা নির্বাচন করুন', 'Select at least 1 favorite genre')),
    showLocation: z.boolean(),
    showReadingLists: z.boolean(),
    allowMessages: z.boolean(),
  });
}

function profileToForm(profile) {
  return {
    fullName: profile?.fullName || '',
    username: profile?.username || '',
    bio: profile?.bio || '',
    location: profile?.location || '',
    interests: profile?.interests || [],
    favoriteGenres: profile?.favoriteGenres || [],
    showLocation: profile?.privacy?.showLocation ?? true,
    showReadingLists: profile?.privacy?.showReadingLists ?? true,
    allowMessages: profile?.privacy?.allowMessages ?? true,
  };
}

export function EditProfilePage() {
  const { isBangla } = useTranslation();
  const navigate = useNavigate();
  const currentUsername = useMemberStore((s) => s.currentUsername);
  const memberFromStore = useMemberStore((s) =>
    s.members.find((m) => m.username === currentUsername)
  );
  const authUser = useAuthStore((s) => s.user);
  const member = memberFromStore || authUser;
  const updateOwnProfile = useMemberStore((s) => s.updateOwnProfile);
  const loadProfile = useMemberStore((s) => s.loadProfile);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);

  const [avatarPreview, setAvatarPreview] = useState(member?.avatarUrl || '');
  const [coverPreview, setCoverPreview] = useState(member?.coverUrl || '');
  const [avatarFile, setAvatarFile] = useState(null);
  const [coverFile, setCoverFile] = useState(null);
  const [avatarRemoved, setAvatarRemoved] = useState(false);
  const [coverRemoved, setCoverRemoved] = useState(false);
  const [uploadProgress, setUploadProgress] = useState({ avatar: null, cover: null });
  const [originalUsername, setOriginalUsername] = useState(member?.username || '');
  // idle | checking | available | taken | unknown (endpoint absent)
  const [usernameStatus, setUsernameStatus] = useState('idle');

  const schema = useMemo(() => makeEditProfileSchema(isBangla), [isBangla]);
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    setError,
    clearErrors,
    setFocus,
    trigger,
    formState: { errors, isDirty },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: profileToForm(member),
  });

  const mediaDirty = Boolean(avatarFile || coverFile || avatarRemoved || coverRemoved);
  const hasUnsaved = isDirty || mediaDirty;
  // Refs mirror dirty state for the async profile-load race guard.
  const dirtyRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = hasUnsaved;
  }, [hasUnsaved]);
  const savedRef = useRef(false);

  // Fresh profile from the API — but never clobber edits the user
  // already made while the request was in flight (reset race), and
  // never apply a superseded response after unmount/username change.
  useEffect(() => {
    if (!currentUsername) return undefined;
    let cancelled = false;
    loadProfile(currentUsername)
      .then((profile) => {
        if (cancelled) return;
        setOriginalUsername(profile.username || '');
        if (dirtyRef.current) return; // user already editing: keep their input
        reset(profileToForm(profile));
        setAvatarPreview(profile.avatarUrl || '');
        setCoverPreview(profile.coverUrl || '');
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUsername]);

  // Re-validate visible errors in the new language on toggle.
  const firstLangRef = useRef(true);
  useEffect(() => {
    if (firstLangRef.current) {
      firstLangRef.current = false;
      return;
    }
    if (Object.keys(errors).length > 0) trigger();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isBangla]);

  // Unsaved-changes warning on tab close / reload.
  useEffect(() => {
    if (!hasUnsaved) return undefined;
    const onBeforeUnload = (event) => {
      if (savedRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hasUnsaved]);

  // Revoke blob previews on unmount only (per-pick revocation below).
  const previewsRef = useRef({ avatar: '', cover: '' });
  previewsRef.current = { avatar: avatarPreview, cover: coverPreview };
  useEffect(
    () => () => {
      for (const url of Object.values(previewsRef.current)) {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url);
      }
    },
    []
  );

  const interests = watch('interests') || [];
  const favoriteGenres = watch('favoriteGenres') || [];
  const bio = watch('bio') || '';
  const usernameValue = (watch('username') || '').trim();
  const debouncedUsername = useDebounce(usernameValue, 500);

  // Debounced username availability (GET /users/check-username).
  useEffect(() => {
    const candidate = debouncedUsername.toLowerCase();
    if (
      !candidate ||
      candidate === (originalUsername || '').toLowerCase() ||
      candidate.length < 3 ||
      candidate.length > 30 ||
      !USERNAME_RE.test(candidate)
    ) {
      setUsernameStatus('idle');
      return undefined;
    }
    const controller = new AbortController();
    setUsernameStatus('checking');
    usersApi
      .checkUsername(candidate, { signal: controller.signal })
      .then((available) => {
        if (controller.signal.aborted) return;
        if (available === true) {
          setUsernameStatus('available');
          clearErrors('username');
        } else if (available === false) {
          setUsernameStatus('taken');
          setError('username', {
            type: 'taken',
            message: isBangla
              ? 'এই ইউজারনেমটি ইতিমধ্যে ব্যবহৃত হচ্ছে'
              : 'This username is already taken',
          });
        } else {
          setUsernameStatus('unknown');
        }
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.code === 'ERR_CANCELED') return;
        // Endpoint not deployed yet (404/405/501): stay silent, the
        // save-time 409 check still protects uniqueness.
        setUsernameStatus('unknown');
      });
    return () => controller.abort();
  }, [debouncedUsername, originalUsername, isBangla, setError, clearErrors]);

  const toggleChip = (field, id) => {
    const current = watch(field) || [];
    const next = current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id];
    setValue(field, next, { shouldValidate: true, shouldDirty: true });
  };

  const handleImagePick = (kind) => (event) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // allow re-picking the same file
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error(isBangla ? 'শুধু ছবি আপলোড করা যাবে।' : 'Only image files can be uploaded.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error(isBangla ? 'ছবি ৫ মেগাবাইটের কম হতে হবে।' : 'Image must be under 5 MB.');
      return;
    }
    const preview = URL.createObjectURL(file);
    if (kind === 'avatar') {
      if (avatarPreview.startsWith('blob:')) URL.revokeObjectURL(avatarPreview);
      setAvatarPreview(preview);
      setAvatarFile(file);
      setAvatarRemoved(false);
    } else {
      if (coverPreview.startsWith('blob:')) URL.revokeObjectURL(coverPreview);
      setCoverPreview(preview);
      setCoverFile(file);
      setCoverRemoved(false);
    }
  };

  const handleRemovePhoto = (kind) => {
    if (kind === 'avatar') {
      if (avatarPreview.startsWith('blob:')) URL.revokeObjectURL(avatarPreview);
      setAvatarPreview('');
      setAvatarFile(null);
      setAvatarRemoved(true);
    } else {
      if (coverPreview.startsWith('blob:')) URL.revokeObjectURL(coverPreview);
      setCoverPreview('');
      setCoverFile(null);
      setCoverRemoved(true);
    }
  };

  const goBack = () => {
    if (hasUnsaved && !savedRef.current) setLeaveConfirmOpen(true);
    else navigate(ROUTES.PROFILE);
  };

  const onSubmit = async (values) => {
    const nextUsername = values.username.trim().toLowerCase();
    if (usernameStatus === 'taken' && nextUsername !== (originalUsername || '').toLowerCase()) {
      setError('username', {
        type: 'taken',
        message: isBangla
          ? 'এই ইউজারনেমটি ইতিমধ্যে ব্যবহৃত হচ্ছে'
          : 'This username is already taken',
      });
      setFocus('username');
      return;
    }
    setIsSubmitting(true);
    try {
      // Upload picked photos first; a failed upload aborts the save
      // so the rest never persists half-applied without the photo.
      const media = {};
      if (avatarFile) {
        const uploaded = await usersApi.uploadProfileMedia('avatar', avatarFile, (pct) =>
          setUploadProgress((v) => ({ ...v, avatar: pct }))
        );
        // Only this kind's URL: a {avatarUrl, coverUrl} response
        // echoes the other photo too, which must not undo a removal.
        if (uploaded.avatarUrl) media.avatarUrl = uploaded.avatarUrl;
      }
      if (coverFile) {
        const uploaded = await usersApi.uploadProfileMedia('cover', coverFile, (pct) =>
          setUploadProgress((v) => ({ ...v, cover: pct }))
        );
        if (uploaded.coverUrl) media.coverUrl = uploaded.coverUrl;
      }
      const saved = await updateOwnProfile({
        fullName: values.fullName,
        username: nextUsername,
        bio: values.bio,
        location: values.location,
        interests: values.interests,
        favoriteGenres: values.favoriteGenres,
        // undefined = leave unchanged; '' = photo removed.
        avatarUrl: media.avatarUrl ?? (avatarRemoved ? '' : undefined),
        coverUrl: media.coverUrl ?? (coverRemoved ? '' : undefined),
      });
      try {
        await usersApi.updateSettings({
          showLocation: values.showLocation,
          showReadingLists: values.showReadingLists,
          allowMessages: values.allowMessages,
        });
      } catch {
        toast.warning(
          isBangla
            ? 'প্রোফাইল সংরক্ষিত হয়েছে, তবে প্রাইভেসি সেটিংস সংরক্ষণ করা যায়নি।'
            : 'Profile saved, but privacy settings could not be saved.'
        );
      }
      savedRef.current = true;
      setOriginalUsername(saved.username || nextUsername);
      setAvatarFile(null);
      setCoverFile(null);
      setAvatarRemoved(false);
      setCoverRemoved(false);
      setAvatarPreview(saved.avatarUrl || '');
      setCoverPreview(saved.coverUrl || '');
      reset(profileToForm({ ...saved, privacy: {
        showLocation: values.showLocation,
        showReadingLists: values.showReadingLists,
        allowMessages: values.allowMessages,
      } }));
      toast.success(isBangla ? 'প্রোফাইল আপডেট করা হয়েছে!' : 'Profile updated!');
      navigate(ROUTES.PROFILE);
    } catch (error) {
      if (error?.status === 409) {
        // Username conflict: inline on the field, not just a toast.
        setUsernameStatus('taken');
        setError('username', {
          type: 'server',
          message: isBangla
            ? 'এই ইউজারনেমটি ইতিমধ্যে ব্যবহৃত হচ্ছে — অন্য একটি বেছে নিন'
            : 'This username is already taken — please choose another',
        });
        setFocus('username');
      } else {
        toast.error(
          error?.message ||
            (isBangla ? 'প্রোফাইল আপডেট করা যায়নি।' : 'Could not update profile.')
        );
      }
    } finally {
      setIsSubmitting(false);
      setUploadProgress({ avatar: null, cover: null });
    }
  };

  const usernameHint =
    usernameStatus === 'checking'
      ? isBangla
        ? 'ইউজারনেম পাওয়া যাচ্ছে কি না যাচাই করা হচ্ছে…'
        : 'Checking availability…'
      : usernameStatus === 'available'
        ? isBangla
          ? '✓ এই ইউজারনেমটি পাওয়া যাচ্ছে'
          : '✓ This username is available'
        : undefined;

  return (
    <>
      <Helmet>
        <title>{isBangla ? 'প্রোফাইল সম্পাদনা — পাঠশালা CBS' : 'Edit Profile — Pathshala CBS'}</title>
      </Helmet>

      <div className="space-y-5 max-w-3xl">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-ink">
              {isBangla ? 'প্রোফাইল সম্পাদনা' : 'Edit Profile'}
            </h1>
            <p className="text-sm text-ink-muted mt-0.5">
              {isBangla
                ? 'আপনার পাবলিক প্রোফাইল ও গোপনীয়তা নিয়ন্ত্রণ করুন।'
                : 'Update your public profile details and privacy preferences.'}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={goBack}>
            <ArrowLeft className="h-4 w-4" />
            <span>{isBangla ? 'ফিরে যান' : 'Back'}</span>
          </Button>
        </div>

        <Card className="p-6 space-y-6">
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
            {/* Cover & Avatar */}
            <div className="relative rounded-2xl border border-dashed border-line bg-surface-muted overflow-hidden h-36 sm:h-44 flex items-center justify-center">
              {coverPreview ? (
                <img src={coverPreview} alt="Cover" className="w-full h-full object-cover" />
              ) : (
                <div className="text-center text-ink-muted text-xs space-y-1">
                  <ImagePlus className="h-6 w-6 mx-auto opacity-70" />
                  <p>{isBangla ? 'কভার ফটো পরিবর্তন করুন' : 'Change cover photo'}</p>
                </div>
              )}
              <div className="absolute bottom-3 right-3 flex items-center gap-2">
                {coverPreview && (
                  <button
                    type="button"
                    onClick={() => handleRemovePhoto('cover')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface/90 text-xs font-semibold text-danger border border-line cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {isBangla ? 'সরান' : 'Remove'}
                  </button>
                )}
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface/90 text-xs font-semibold text-ink border border-line cursor-pointer">
                  <Camera className="h-3.5 w-3.5" />
                  {uploadProgress.cover != null
                    ? `${uploadProgress.cover}%`
                    : isBangla
                      ? 'কভার'
                      : 'Cover'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={handleImagePick('cover')}
                  />
                </label>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 -mt-12 pl-3 relative z-10">
              <Avatar src={avatarPreview} name={watch('fullName')} size="xl" className="ring-4 ring-surface rounded-full" />
              <label className="mt-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-line bg-surface text-xs font-semibold text-ink cursor-pointer">
                <Camera className="h-3.5 w-3.5 text-secondary" />
                {uploadProgress.avatar != null
                  ? `${isBangla ? 'আপলোড হচ্ছে' : 'Uploading'} ${uploadProgress.avatar}%`
                  : isBangla
                    ? 'প্রোফাইল ছবি'
                    : 'Photo'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={handleImagePick('avatar')}
                />
              </label>
              {avatarPreview && (
                <button
                  type="button"
                  onClick={() => handleRemovePhoto('avatar')}
                  className="mt-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-line bg-surface text-xs font-semibold text-danger cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {isBangla ? 'ছবি সরান' : 'Remove photo'}
                </button>
              )}
            </div>
            {(avatarFile || coverFile) && (
              <p className="text-xs text-ink-muted -mt-2">
                {isBangla
                  ? 'নতুন ছবি “পরিবর্তন সংরক্ষণ করুন” চাপলেই আপলোড হবে।'
                  : 'New photos upload when you press “Save Changes”.'}
              </p>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Input
                id="edit-fullName"
                label={isBangla ? 'পূর্ণ নাম' : 'Full name'}
                error={errors.fullName?.message}
                {...register('fullName')}
              />
              <Input
                id="edit-username"
                label={isBangla ? 'ইউজারনেম' : 'Username'}
                error={errors.username?.message}
                hint={usernameHint}
                autoComplete="username"
                {...register('username', {
                  onChange: () => {
                    if (usernameStatus === 'taken') setUsernameStatus('idle');
                  },
                })}
              />
            </div>

            <div className="space-y-1">
              <Textarea
                id="edit-bio"
                rows={3}
                label={isBangla ? 'সংক্ষিপ্ত বায়ো' : 'Short bio'}
                error={errors.bio?.message}
                maxLength={240}
                {...register('bio')}
              />
              <p className="text-right text-xs text-ink-muted">{bio.length}/240</p>
            </div>

            <Input
              id="edit-location"
              label={isBangla ? 'অবস্থান (ঐচ্ছিক)' : 'Location (optional)'}
              error={errors.location?.message}
              {...register('location')}
            />

            {/* Interests */}
            <div className="space-y-2">
              <p className="text-sm font-medium text-ink">
                {isBangla ? 'পাঠ্য আগ্রহ' : 'Reading interests'}
              </p>
              <div className="flex flex-wrap gap-2">
                {READING_INTERESTS.map((item) => {
                  const active = interests.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleChip('interests', item.id)}
                      aria-pressed={active}
                      className={cn(
                        'px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer',
                        active
                          ? 'bg-primary text-white border-primary'
                          : 'bg-surface text-ink-muted border-line hover:border-secondary'
                      )}
                    >
                      {isBangla ? item.labelBn : item.labelEn}
                    </button>
                  );
                })}
              </div>
              {errors.interests && (
                <p className="text-xs text-danger">{errors.interests.message}</p>
              )}
            </div>

            {/* Genres */}
            <div className="space-y-2">
              <p className="text-sm font-medium text-ink">
                {isBangla ? 'প্রিয় বইয়ের ধারা' : 'Favorite genres'}
              </p>
              <div className="flex flex-wrap gap-2">
                {BOOK_GENRES.map((item) => {
                  const active = favoriteGenres.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleChip('favoriteGenres', item.id)}
                      aria-pressed={active}
                      className={cn(
                        'px-3 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer',
                        active
                          ? 'bg-secondary text-white border-secondary'
                          : 'bg-surface text-ink-muted border-line hover:border-secondary'
                      )}
                    >
                      {isBangla ? item.labelBn : item.labelEn}
                    </button>
                  );
                })}
              </div>
              {errors.favoriteGenres && (
                <p className="text-xs text-danger">{errors.favoriteGenres.message}</p>
              )}
            </div>

            {/* Privacy Controls */}
            <div className="pt-4 border-t border-line space-y-3">
              <h2 className="text-sm font-semibold text-ink">
                {isBangla ? 'প্রাইভেসি নিয়ন্ত্রণ' : 'Privacy Controls'}
              </h2>
              <label className="flex items-center justify-between gap-3 text-sm text-ink cursor-pointer">
                <span>{isBangla ? 'প্রোফাইলে অবস্থান দেখান' : 'Show location on profile'}</span>
                <input type="checkbox" className="h-4 w-4 accent-primary" {...register('showLocation')} />
              </label>
              <label className="flex items-center justify-between gap-3 text-sm text-ink cursor-pointer">
                <span>{isBangla ? 'পাঠতালিকা অন্যদের দেখান' : 'Make reading lists public'}</span>
                <input type="checkbox" className="h-4 w-4 accent-primary" {...register('showReadingLists')} />
              </label>
              <label className="flex items-center justify-between gap-3 text-sm text-ink cursor-pointer">
                <span>{isBangla ? 'অন্য সদস্যদের মেসেজ গ্রহণ করুন' : 'Allow direct messages'}</span>
                <input type="checkbox" className="h-4 w-4 accent-primary" {...register('allowMessages')} />
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <p className="text-xs text-ink-muted" role="status">
                {hasUnsaved
                  ? isBangla
                    ? 'সংরক্ষণ না করা পরিবর্তন আছে।'
                    : 'You have unsaved changes.'
                  : ''}
              </p>
              <div className="flex gap-3">
                <Button variant="outline" type="button" onClick={goBack}>
                  {isBangla ? 'বাতিল' : 'Cancel'}
                </Button>
                <Button variant="primary" type="submit" isLoading={isSubmitting}>
                  <Save className="h-4 w-4" />
                  <span>{isBangla ? 'পরিবর্তন সংরক্ষণ করুন' : 'Save Changes'}</span>
                </Button>
              </div>
            </div>
          </form>
        </Card>
      </div>

      <ConfirmDialog
        open={leaveConfirmOpen}
        title={isBangla ? 'সংরক্ষণ না করেই বের হবেন?' : 'Leave without saving?'}
        description={
          isBangla
            ? 'আপনার করা পরিবর্তনগুলো সংরক্ষণ করা হয়নি। এখন বের হলে সেগুলো হারিয়ে যাবে।'
            : 'Your changes have not been saved. Leaving now will discard them.'
        }
        confirmLabel={isBangla ? 'বের হয়ে যান' : 'Discard & leave'}
        cancelLabel={isBangla ? 'থাকুন' : 'Stay'}
        onConfirm={() => {
          setLeaveConfirmOpen(false);
          navigate(ROUTES.PROFILE);
        }}
        onCancel={() => setLeaveConfirmOpen(false)}
      />
    </>
  );
}
