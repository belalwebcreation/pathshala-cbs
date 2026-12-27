import { useEffect, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeft, Camera, ImagePlus, Save } from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Avatar } from '@/components/common/Avatar';
import { Button } from '@/components/common/Button';
import { Input, Textarea } from '@/components/forms/Input';
import { useMemberStore } from '@/store/useMemberStore';
import { useAuthStore } from '@/store/useAuthStore';
import { usersApi } from '@/services/api';
import { useTranslation } from '@/hooks/useTranslation';
import { BOOK_GENRES, READING_INTERESTS } from '@/constants/onboarding';
import { ROUTES } from '@/constants/routes';
import { cn } from '@/utils/cn';

const editProfileSchema = z.object({
  fullName: z.string().trim().min(2, 'পূর্ণ নাম কমপক্ষে ২ অক্ষরের হতে হবে').max(80),
  username: z
    .string()
    .trim()
    .min(3, 'ইউজারনেম কমপক্ষে ৩ অক্ষরের হতে হবে')
    .max(30)
    .regex(/^[a-zA-Z0-9._-]+$/, 'শুধু ইংরেজি অক্ষর, সংখ্যা, ডট, আন্ডারস্কোর ও হাইফেন'),
  bio: z.string().trim().max(240).optional().default(''),
  location: z.string().trim().max(80).optional().default(''),
  interests: z.array(z.string()).min(1, 'কমপক্ষে ১টি আগ্রহ নির্বাচন করুন'),
  favoriteGenres: z.array(z.string()).min(1, 'কমপক্ষে ১টি বইয়ের ধারা নির্বাচন করুন'),
  showLocation: z.boolean(),
  showReadingLists: z.boolean(),
  allowMessages: z.boolean(),
});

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

  const [avatarPreview, setAvatarPreview] = useState(member?.avatarUrl || '');
  const [coverPreview, setCoverPreview] = useState(member?.coverUrl || '');

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(editProfileSchema),
    defaultValues: {
      fullName: member?.fullName || '',
      username: member?.username || '',
      bio: member?.bio || '',
      location: member?.location || '',
      interests: member?.interests || [],
      favoriteGenres: member?.favoriteGenres || [],
      showLocation: member?.privacy?.showLocation ?? true,
      showReadingLists: member?.privacy?.showReadingLists ?? true,
      allowMessages: member?.privacy?.allowMessages ?? true,
    },
  });

  useEffect(() => {
    if (!currentUsername) return;
    loadProfile(currentUsername)
      .then((profile) => {
        reset({
          fullName: profile.fullName || '',
          username: profile.username || '',
          bio: profile.bio || '',
          location: profile.location || '',
          interests: profile.interests || [],
          favoriteGenres: profile.favoriteGenres || [],
          showLocation: profile.privacy?.showLocation ?? true,
          showReadingLists: profile.privacy?.showReadingLists ?? true,
          allowMessages: profile.privacy?.allowMessages ?? true,
        });
        setAvatarPreview(profile.avatarUrl || '');
        setCoverPreview(profile.coverUrl || '');
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUsername]);

  useEffect(() => {
    return () => {
      if (avatarPreview.startsWith('blob:')) URL.revokeObjectURL(avatarPreview);
      if (coverPreview.startsWith('blob:')) URL.revokeObjectURL(coverPreview);
    };
  }, [avatarPreview, coverPreview]);

  const interests = watch('interests') || [];
  const favoriteGenres = watch('favoriteGenres') || [];
  const bio = watch('bio') || '';

  const toggleChip = (field, id) => {
    const current = watch(field) || [];
    const next = current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id];
    setValue(field, next, { shouldValidate: true });
  };

  const handleImagePick = (event, setter, currentUrl) => {
    const file = event.target.files?.[0];
    if (!file || !file.type.startsWith('image/')) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error(isBangla ? 'ছবি ৫ মেগাবাইটের কম হতে হবে।' : 'Image must be under 5 MB.');
      return;
    }
    if (currentUrl.startsWith('blob:')) URL.revokeObjectURL(currentUrl);
    setter(URL.createObjectURL(file));
  };

  const onSubmit = async (values) => {
    setIsSubmitting(true);
    try {
      // Avatar/cover uploads have no backend endpoint yet; blob
      // previews are filtered out in the store and never persisted.
      await updateOwnProfile({
        fullName: values.fullName,
        username: values.username.toLowerCase(),
        bio: values.bio,
        location: values.location,
        interests: values.interests,
        favoriteGenres: values.favoriteGenres,
        avatarUrl: avatarPreview,
        coverUrl: coverPreview,
      });
      await usersApi.updateSettings({
        showLocation: values.showLocation,
        showReadingLists: values.showReadingLists,
        allowMessages: values.allowMessages,
      });
      toast.success(isBangla ? 'প্রোফাইল আপডেট করা হয়েছে!' : 'Profile updated!');
      navigate(ROUTES.PROFILE);
    } catch (error) {
      toast.error(error?.message || (isBangla ? 'প্রোফাইল আপডেট করা যায়নি।' : 'Could not update profile.'));
    } finally {
      setIsSubmitting(false);
    }
  };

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
                ? 'আপনার পাবলিক প্রোফাইল ও গোপনীয়তা নিয়ন্ত্রণ করুন।'
                : 'Update your public profile details and privacy preferences.'}
            </p>
          </div>
          <Link to={ROUTES.PROFILE}>
            <Button variant="outline" size="sm">
              <ArrowLeft className="h-4 w-4" />
              <span>{isBangla ? 'ফিরে যান' : 'Back'}</span>
            </Button>
          </Link>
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
              <label className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface/90 text-xs font-semibold text-ink border border-line cursor-pointer">
                <Camera className="h-3.5 w-3.5" />
                {isBangla ? 'কভার' : 'Cover'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(e) => handleImagePick(e, setCoverPreview, coverPreview)}
                />
              </label>
            </div>

            <div className="flex items-center gap-4 -mt-12 pl-3 relative z-10">
              <Avatar src={avatarPreview} name={watch('fullName')} size="xl" className="ring-4 ring-surface rounded-full" />
              <label className="mt-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-line bg-surface text-xs font-semibold text-ink cursor-pointer">
                <Camera className="h-3.5 w-3.5 text-secondary" />
                {isBangla ? 'প্রোফাইল ছবি' : 'Photo'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  onChange={(e) => handleImagePick(e, setAvatarPreview, avatarPreview)}
                />
              </label>
            </div>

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
                {...register('username')}
              />
            </div>

            <div className="space-y-1">
              <Textarea
                id="edit-bio"
                rows={3}
                label={isBangla ? 'সংক্ষিপ্ত বায়ো' : 'Short bio'}
                error={errors.bio?.message}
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
                {isBangla ? 'প্রিয় বইয়ের ধারা' : 'Favorite genres'}
              </p>
              <div className="flex flex-wrap gap-2">
                {BOOK_GENRES.map((item) => {
                  const active = favoriteGenres.includes(item.id);
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => toggleChip('favoriteGenres', item.id)}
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
                {isBangla ? 'প্রাইভেসি নিয়ন্ত্রণ' : 'Privacy Controls'}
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

            <div className="flex justify-end gap-3 pt-2">
              <Link to={ROUTES.PROFILE}>
                <Button variant="outline" type="button">
                  {isBangla ? 'বাতিল' : 'Cancel'}
                </Button>
              </Link>
              <Button variant="primary" type="submit" isLoading={isSubmitting}>
                <Save className="h-4 w-4" />
                <span>{isBangla ? 'পরিবর্তন সংরক্ষণ করুন' : 'Save Changes'}</span>
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </>
  );
}
