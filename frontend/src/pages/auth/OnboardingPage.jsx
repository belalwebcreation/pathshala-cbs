import { useEffect, useMemo, useState } from 'react';
import { Helmet } from 'react-helmet-async';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { motion as Motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft,
  ArrowRight,
  Camera,
  Check,
  CheckCircle2,
  ImagePlus,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { Card } from '@/components/common/Card';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { Input, Textarea } from '@/components/forms/Input';
import { Avatar } from '@/components/common/Avatar';
import { useTranslation } from '@/hooks/useTranslation';
import { getFullOnboardingSchema } from '@/schemas/auth';
import { BOOK_GENRES, READING_INTERESTS } from '@/constants/onboarding';
import { ROUTES } from '@/constants/routes';
import { usersApi } from '@/services/api';
import { useAuthStore } from '@/store/useAuthStore';
import { cn } from '@/utils/cn';

const STEPS = [
  { id: 1, titleBn: 'পরিচয় ও ছবি', titleEn: 'Identity & Photos' },
  { id: 2, titleBn: 'পরিচিতি ও আগ্রহ', titleEn: 'Bio & Interests' },
  { id: 3, titleBn: 'অতিরিক্ত তথ্য ও সম্পন্ন', titleEn: 'Details & Confirm' },
];

export function OnboardingPage() {
  const { isBangla } = useTranslation();
  const navigate = useNavigate();
  const authUser = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [step, setStep] = useState(1);
  const [completed, setCompleted] = useState(false);
  const [avatarPreview, setAvatarPreview] = useState(authUser?.avatarUrl || '');
  const [coverPreview, setCoverPreview] = useState(authUser?.coverUrl || '');
  const [avatarFile, setAvatarFile] = useState(null);
  const [coverFile, setCoverFile] = useState(null);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    trigger,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(useMemo(() => getFullOnboardingSchema(isBangla), [isBangla])),
    mode: 'onTouched',
    defaultValues: {
      fullName: authUser?.fullName || '',
      username: authUser?.username || '',
      bio: '',
      interests: [],
      favoriteGenres: [],
      location: '',
      dateOfBirth: '',
      acceptGuidelines: false,
    },
  });

  useEffect(() => {
    return () => {
      if (avatarPreview?.startsWith('blob:')) URL.revokeObjectURL(avatarPreview);
      if (coverPreview?.startsWith('blob:')) URL.revokeObjectURL(coverPreview);
    };
  }, [avatarPreview, coverPreview]);

  const selectedInterests = watch('interests') || [];
  const selectedGenres = watch('favoriteGenres') || [];
  const bioValue = watch('bio') || '';
  const fullNameValue = watch('fullName') || '';
  const usernameValue = watch('username') || '';

  const toggleSelection = (field, id) => {
    const current = watch(field) || [];
    const next = current.includes(id)
      ? current.filter((item) => item !== id)
      : [...current, id];
    setValue(field, next, { shouldValidate: true });
  };

  const handleImagePick = (event, setter, currentUrl, fileSetter) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error(isBangla ? 'অনুগ্রহ করে শুধু ছবি নির্বাচন করুন।' : 'Please select an image file.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error(isBangla ? 'ছবির আকার ৫ মেগাবাইটের কম হতে হবে।' : 'Image size must be under 5 MB.');
      return;
    }
    if (currentUrl?.startsWith('blob:')) URL.revokeObjectURL(currentUrl);
    fileSetter?.(file);
    setter(URL.createObjectURL(file));
  };

  const handleNext = async () => {
    let fieldsToValidate = [];
    if (step === 1) fieldsToValidate = ['fullName', 'username'];
    if (step === 2) fieldsToValidate = ['bio', 'interests', 'favoriteGenres'];

    const isValid = await trigger(fieldsToValidate);
    if (isValid) setStep((s) => Math.min(3, s + 1));
  };

  const onSubmit = async (values) => {
    setIsSubmitting(true);
    try {
      const user = await usersApi.updateProfile({
        fullName: values.fullName,
        username: values.username.toLowerCase(),
        bio: values.bio || '',
        location: values.location || '',
        interests: values.interests,
        favoriteGenres: values.favoriteGenres,
        onboardingCompleted: true,
        acceptGuidelines: true,
      });
      // Upload the picked avatar/cover to Cloudinary via
      // POST /users/profile/media (profile fields saved first, so a
      // username clash does not leave stray image changes behind).
      let merged = { ...authUser, ...user, onboardingCompleted: true };
      const uploads = [
        ['avatar', avatarFile],
        ['cover', coverFile],
      ].filter(([, file]) => file);
      for (const [kind, file] of uploads) {
        try {
          const result = await usersApi.uploadProfileMedia(kind, file);
          merged = { ...merged, ...result };
        } catch {
          toast.error(
            isBangla
              ? 'প্রোফাইল সেভ হয়েছে, কিন্তু একটি ছবি আপলোড করা যায়নি। প্রোফাইল সম্পাদনা থেকে আবার চেষ্টা করুন।'
              : 'Profile saved, but one photo could not be uploaded. Retry from Edit Profile.'
          );
        }
      }
      setUser(merged);
      setCompleted(true);
      toast.success(
        isBangla ? 'প্রোফাইল সেটআপ সম্পন্ন!' : 'Profile setup complete!'
      );
    } catch (error) {
      toast.error(
        error?.message ||
          (isBangla ? 'প্রোফাইল সংরক্ষণ করা যায়নি।' : 'Could not save your profile.')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const progressPercent = Math.round((step / STEPS.length) * 100);

  if (completed) {
    return (
      <>
        <Helmet>
          <title>{isBangla ? 'স্বাগতম — পাঠশালা CBS' : 'Welcome — Pathshala CBS'}</title>
        </Helmet>
        <section className="max-w-xl mx-auto px-4 py-14">
          <Card className="p-8 text-center space-y-5">
            <div className="mx-auto h-14 w-14 rounded-2xl bg-success/15 text-success flex items-center justify-center">
              <CheckCircle2 className="h-7 w-7" aria-hidden="true" />
            </div>
            <Badge tone="accent" className="mx-auto">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              {isBangla ? 'স্বাগতম!' : 'All Set!'}
            </Badge>
            <h1 className="text-2xl font-bold text-ink">
              {isBangla
                ? `পাঠশালা CBS-এ স্বাগতম, ${fullNameValue || 'পাঠক'}!`
                : `Welcome to Pathshala CBS, ${fullNameValue || 'Reader'}!`}
            </h1>
            <p className="text-sm text-ink-muted leading-relaxed">
              {isBangla
                ? 'কমিউনিটির অ্যাডমিন সেটিংস অনুযায়ী আপনার সদস্যপদ সরাসরি সক্রিয় (Active) অথবা অনুমোদনের অপেক্ষায় (Pending Approval) থাকতে পারে।'
                : 'Depending on admin settings, your membership will be Active immediately or Pending Approval.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Button variant="primary" size="lg" onClick={() => navigate(ROUTES.FEED)}>
                {isBangla ? 'কমিউনিটি ফিডে যান' : 'Go to Community Feed'}
              </Button>
              <Button variant="outline" size="lg" onClick={() => { setCompleted(false); setStep(1); }}>
                {isBangla ? 'পুনরায় সম্পাদনা করুন' : 'Edit Details'}
              </Button>
            </div>
          </Card>
        </section>
      </>
    );
  }

  return (
    <>
      <Helmet>
        <title>
          {isBangla ? 'প্রোফাইল সেটআপ — পাঠশালা CBS' : 'Onboarding — Pathshala CBS'}
        </title>
      </Helmet>

      <section className="max-w-3xl mx-auto px-4 sm:px-6 py-10 sm:py-12 space-y-6">
        <div className="space-y-2 text-center">
          <Badge tone="primary">
            {isBangla ? 'ধাপ ' + step + ' / ৩' : `Step ${step} of 3`}
          </Badge>
          <h1 className="text-2xl sm:text-3xl font-bold text-primary dark:text-white">
            {isBangla ? 'আপনার পাঠক প্রোফাইল সাজিয়ে নিন' : 'Complete Your Reader Profile'}
          </h1>
          <p className="text-sm text-ink-muted">
            {isBangla
              ? 'কমিউনিটির অন্য পাঠক ও সাহিত্যপ্রেমীরা আপনাকে এই পরিচয়ে চিনবেন।'
              : 'Help fellow readers and thinkers discover your literary interests.'}
          </p>
        </div>

        {/* Progress Bar & Step Indicators */}
        <div className="space-y-3">
          <div className="h-2 rounded-full bg-surface-muted overflow-hidden" role="progressbar" aria-valuenow={progressPercent} aria-valuemin={0} aria-valuemax={100}>
            <div
              className="h-full bg-secondary transition-all duration-300 rounded-full"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
          <div className="grid grid-cols-3 gap-2">
            {STEPS.map((s) => {
              const isDone = s.id < step;
              const isCurrent = s.id === step;
              return (
                <div
                  key={s.id}
                  className={cn(
                    'flex items-center justify-center gap-2 py-2 px-2 rounded-xl text-xs font-semibold transition-colors',
                    isCurrent
                      ? 'bg-primary/10 text-primary dark:bg-secondary/20 dark:text-blue-200'
                      : isDone
                        ? 'text-success'
                        : 'text-ink-muted'
                  )}
                >
                  <span
                    className={cn(
                      'h-5 w-5 rounded-full inline-flex items-center justify-center text-[11px] shrink-0',
                      isDone
                        ? 'bg-success text-white'
                        : isCurrent
                          ? 'bg-primary text-white'
                          : 'bg-surface-muted text-ink-muted'
                    )}
                  >
                    {isDone ? <Check className="h-3 w-3" /> : s.id}
                  </span>
                  <span className="truncate hidden sm:inline">
                    {isBangla ? s.titleBn : s.titleEn}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <Card className="p-6 sm:p-8">
          <form onSubmit={handleSubmit(onSubmit)} noValidate>
            <AnimatePresence mode="wait">
              {step === 1 && (
                <Motion.div
                  key="step-1"
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -12 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-6"
                >
                  {/* Cover & Avatar Preview */}
                  <div className="relative rounded-2xl border border-dashed border-line bg-surface-muted overflow-hidden">
                    <div className="h-36 sm:h-44 w-full relative flex items-center justify-center">
                      {coverPreview ? (
                        <img src={coverPreview} alt="Cover preview" className="w-full h-full object-cover" />
                      ) : (
                        <div className="text-center text-ink-muted space-y-1">
                          <ImagePlus className="h-6 w-6 mx-auto opacity-70" />
                          <p className="text-xs font-medium">
                            {isBangla ? 'কভার ফটো (ঐচ্ছিক)' : 'Cover photo (optional)'}
                          </p>
                        </div>
                      )}
                      <label className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface/90 text-xs font-semibold text-ink border border-line cursor-pointer hover:bg-surface">
                        <Camera className="h-3.5 w-3.5" />
                        {isBangla ? 'কভার নির্বাচন' : 'Choose Cover'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="sr-only"
                          onChange={(e) => handleImagePick(e, setCoverPreview, coverPreview, setCoverFile)}
                        />
                      </label>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 -mt-12 pl-4 relative z-10">
                    <Avatar src={avatarPreview} name={fullNameValue || 'পা'} size="xl" className="ring-4 ring-surface rounded-full" />
                    <label className="mt-10 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-line bg-surface text-xs font-semibold text-ink hover:bg-surface-muted cursor-pointer">
                      <Camera className="h-3.5 w-3.5 text-secondary" />
                      {isBangla ? 'প্রোফাইল ছবি' : 'Profile Photo'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        className="sr-only"
                        onChange={(e) => handleImagePick(e, setAvatarPreview, avatarPreview, setAvatarFile)}
                      />
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                    <Input
                      id="onb-name"
                      label={isBangla ? 'পূর্ণ নাম *' : 'Full name *'}
                      placeholder={isBangla ? 'যেমন: ফারহানা রহমান' : 'e.g., Farhana Rahman'}
                      error={errors.fullName?.message}
                      {...register('fullName')}
                    />
                    <Input
                      id="onb-username"
                      label={isBangla ? 'ইউনিক ইউজারনেম *' : 'Unique username *'}
                      placeholder="farhana_reads"
                      hint={isBangla ? 'ছোট অক্ষর, সংখ্যা বা _ ব্যবহার করুন' : 'Lowercase letters, numbers, or _'}
                      error={errors.username?.message}
                      {...register('username')}
                    />
                  </div>
                </Motion.div>
              )}

              {step === 2 && (
                <Motion.div
                  key="step-2"
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -12 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-6"
                >
                  <div className="space-y-1">
                    <Textarea
                      id="onb-bio"
                      rows={3}
                      label={isBangla ? 'সংক্ষিপ্ত বায়ো' : 'Short bio'}
                      placeholder={
                        isBangla
                          ? 'আপনি কী ধরনের বই পড়তে ভালোবাসেন, সংক্ষেপে লিখুন...'
                          : 'Share a few words about your reading taste...'
                      }
                      error={errors.bio?.message}
                      {...register('bio')}
                    />
                    <p className="text-right text-xs text-ink-muted">{bioValue.length}/240</p>
                  </div>

                  <div className="space-y-2.5">
                    <p className="text-sm font-medium text-ink">
                      {isBangla ? 'পাঠ্য আগ্রহ নির্বাচন করুন *' : 'Reading interests *'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {READING_INTERESTS.map((item) => {
                        const active = selectedInterests.includes(item.id);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => toggleSelection('interests', item.id)}
                            aria-pressed={active}
                            className={cn(
                              'px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer',
                              active
                                ? 'bg-primary text-white border-primary'
                                : 'bg-surface text-ink-muted border-line hover:border-secondary hover:text-ink'
                            )}
                          >
                            {isBangla ? item.labelBn : item.labelEn}
                          </button>
                        );
                      })}
                    </div>
                    {errors.interests && (
                      <p role="alert" className="text-xs font-medium text-danger">
                        {errors.interests.message}
                      </p>
                    )}
                  </div>

                  <div className="space-y-2.5">
                    <p className="text-sm font-medium text-ink">
                      {isBangla ? 'প্রিয় বইয়ের ধারা *' : 'Favorite book genres *'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {BOOK_GENRES.map((item) => {
                        const active = selectedGenres.includes(item.id);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => toggleSelection('favoriteGenres', item.id)}
                            aria-pressed={active}
                            className={cn(
                              'px-3.5 py-1.5 rounded-full text-xs font-semibold border transition-colors cursor-pointer',
                              active
                                ? 'bg-secondary text-white border-secondary'
                                : 'bg-surface text-ink-muted border-line hover:border-secondary hover:text-ink'
                            )}
                          >
                            {isBangla ? item.labelBn : item.labelEn}
                          </button>
                        );
                      })}
                    </div>
                    {errors.favoriteGenres && (
                      <p role="alert" className="text-xs font-medium text-danger">
                        {errors.favoriteGenres.message}
                      </p>
                    )}
                  </div>
                </Motion.div>
              )}

              {step === 3 && (
                <Motion.div
                  key="step-3"
                  initial={{ opacity: 0, x: 12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -12 }}
                  transition={{ duration: 0.2 }}
                  className="space-y-6"
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <Input
                      id="onb-location"
                      label={isBangla ? 'অবস্থান (ঐচ্ছিক)' : 'Location (optional)'}
                      placeholder={isBangla ? 'যেমন: ঢাকা, বাংলাদেশ' : 'e.g., Dhaka, Bangladesh'}
                      error={errors.location?.message}
                      {...register('location')}
                    />
                    <Input
                      id="onb-dob"
                      type="date"
                      label={isBangla ? 'জন্মতারিখ (ঐচ্ছিক)' : 'Date of birth (optional)'}
                      error={errors.dateOfBirth?.message}
                      {...register('dateOfBirth')}
                    />
                  </div>

                  {/* Summary card */}
                  <div className="rounded-2xl border border-line bg-bg p-4 flex items-center gap-3.5">
                    <Avatar src={avatarPreview} name={fullNameValue || 'পা'} size="lg" />
                    <div className="min-w-0">
                      <p className="font-semibold text-ink truncate">
                        {fullNameValue || (isBangla ? 'আপনার নাম' : 'Your name')}
                      </p>
                      <p className="text-xs text-ink-muted truncate">
                        @{usernameValue || 'username'} • {selectedInterests.length}{' '}
                        {isBangla ? 'টি আগ্রহ' : 'interests'} • {selectedGenres.length}{' '}
                        {isBangla ? 'টি ধারা' : 'genres'}
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <label className="flex items-start gap-2.5 text-sm text-ink-muted cursor-pointer">
                      <input
                        type="checkbox"
                        className="mt-1 h-4 w-4 rounded border-line accent-primary"
                        {...register('acceptGuidelines')}
                      />
                      <span>
                        {isBangla ? (
                          <>
                            আমি পাঠশালা CBS-এর{' '}
                            <Link to={ROUTES.GUIDELINES} className="text-secondary font-medium hover:underline">
                              কমিউনিটি নীতিমালা
                            </Link>{' '}
                            মেনে চলব।
                          </>
                        ) : (
                          <>
                            I accept the Pathshala CBS{' '}
                            <Link to={ROUTES.GUIDELINES} className="text-secondary font-medium hover:underline">
                              Community Guidelines
                            </Link>
                            .
                          </>
                        )}
                      </span>
                    </label>
                    {errors.acceptGuidelines && (
                      <p role="alert" className="text-xs font-medium text-danger">
                        {errors.acceptGuidelines.message}
                      </p>
                    )}
                  </div>
                </Motion.div>
              )}
            </AnimatePresence>

            <div className="flex items-center justify-between gap-3 pt-6 mt-6 border-t border-line">
              <Button
                type="button"
                variant="outline"
                onClick={() => setStep((s) => Math.max(1, s - 1))}
                disabled={step === 1}
              >
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>{isBangla ? 'পেছনে' : 'Back'}</span>
              </Button>

              {step < 3 ? (
                <Button type="button" variant="primary" onClick={handleNext}>
                  <span>{isBangla ? 'পরবর্তী ধাপ' : 'Next Step'}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              ) : (
                <Button type="submit" variant="accent" isLoading={isSubmitting}>
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>{isBangla ? 'প্রোফাইল সম্পন্ন করুন' : 'Complete Profile'}</span>
                </Button>
              )}
            </div>
          </form>
        </Card>
      </section>
    </>
  );
}
