import { z } from 'zod';

const M = {
  bn: {
    emailReq: 'ইমেইল লিখুন', emailBad: 'সঠিক ইমেইল ঠিকানা লিখুন',
    pwReq: 'পাসওয়ার্ড লিখুন', pwMin: 'পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে',
    pwLetter: 'কমপক্ষে একটি ইংরেজি অক্ষর থাকতে হবে', pwNum: 'কমপক্ষে একটি সংখ্যা থাকতে হবে',
    nameMin: 'পূর্ণ নাম কমপক্ষে ২ অক্ষরের হতে হবে', nameMax: 'নাম সর্বোচ্চ ৮০ অক্ষরের হতে পারে',
    confirmReq: 'পাসওয়ার্ড নিশ্চিত করুন', guidelines: 'কমিউনিটি নীতিমালা মেনে নিতে হবে',
    mismatch: 'দুটি পাসওয়ার্ড মেলেনি',
    userMin: 'ইউজারনেম কমপক্ষে ৩ অক্ষরের হতে হবে', userMax: 'ইউজারনেম সর্বোচ্চ ৩০ অক্ষরের হতে পারে',
    userChars: 'শুধু ইংরেজি অক্ষর, সংখ্যা, ডট, আন্ডারস্কোর ও হাইফেন ব্যবহার করুন',
    bioMax: 'বায়ো সর্বোচ্চ ২৪০ অক্ষরের হতে পারে',
    interests: 'কমপক্ষে ১টি পাঠ্য আগ্রহ নির্বাচন করুন', genres: 'কমপক্ষে ১টি প্রিয় বইয়ের ধারা নির্বাচন করুন',
    agree: 'কমিউনিটি নীতিমালায় সম্মতি দিন',
  },
  en: {
    emailReq: 'Enter your email', emailBad: 'Enter a valid email address',
    pwReq: 'Enter your password', pwMin: 'Password must be at least 8 characters',
    pwLetter: 'Password must contain at least one letter', pwNum: 'Password must contain at least one number',
    nameMin: 'Full name must be at least 2 characters', nameMax: 'Name can be at most 80 characters',
    confirmReq: 'Confirm your password', guidelines: 'You must accept the community guidelines',
    mismatch: 'Passwords do not match',
    userMin: 'Username must be at least 3 characters', userMax: 'Username can be at most 30 characters',
    userChars: 'Use only letters, numbers, dots, underscores and hyphens',
    bioMax: 'Bio can be at most 240 characters',
    interests: 'Select at least 1 reading interest', genres: 'Select at least 1 favourite book genre',
    agree: 'Please agree to the community guidelines',
  },
};
const m = (isBangla) => (isBangla ? M.bn : M.en);
const email = (t) => z.string().trim().min(1, t.emailReq).email(t.emailBad);

export function getLoginSchema(isBangla) {
  const t = m(isBangla);
  return z.object({ email: email(t), password: z.string().min(1, t.pwReq) });
}
export function getRegisterSchema(isBangla) {
  const t = m(isBangla);
  return z.object({
    fullName: z.string().trim().min(2, t.nameMin).max(80, t.nameMax),
    email: email(t),
    password: z.string().min(8, t.pwMin).regex(/[A-Za-z]/, t.pwLetter).regex(/[0-9]/, t.pwNum),
    confirmPassword: z.string().min(1, t.confirmReq),
    acceptGuidelines: z.literal(true, { errorMap: () => ({ message: t.guidelines }) }),
  }).refine((d) => d.password === d.confirmPassword, { message: t.mismatch, path: ['confirmPassword'] });
}
export function getForgotPasswordSchema(isBangla) {
  return z.object({ email: email(m(isBangla)) });
}
export function getFullOnboardingSchema(isBangla) {
  const t = m(isBangla);
  return z.object({
    fullName: z.string().trim().min(2, t.nameMin).max(80, t.nameMax),
    username: z.string().trim().min(3, t.userMin).max(30, t.userMax).regex(/^[a-zA-Z0-9._-]+$/, t.userChars),
    bio: z.string().trim().max(240, t.bioMax).optional().default(''),
    interests: z.array(z.string()).min(1, t.interests),
    favoriteGenres: z.array(z.string()).min(1, t.genres),
    location: z.string().trim().max(80).optional().default(''),
    dateOfBirth: z.string().optional().default(''),
    acceptGuidelines: z.literal(true, { errorMap: () => ({ message: t.agree }) }),
  });
}
// Back-compat defaults (English, the default language)
export const loginSchema = getLoginSchema(false);
export const registerSchema = getRegisterSchema(false);
export const forgotPasswordSchema = getForgotPasswordSchema(false);
export const fullOnboardingSchema = getFullOnboardingSchema(false);
