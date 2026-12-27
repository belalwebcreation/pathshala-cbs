import { z } from 'zod';

export const loginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'ইমেইল লিখুন')
    .email('সঠিক ইমেইল ঠিকানা লিখুন'),
  password: z
    .string()
    .min(8, 'পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে'),
});

export const registerSchema = z
  .object({
    fullName: z
      .string()
      .trim()
      .min(2, 'পূর্ণ নাম কমপক্ষে ২ অক্ষরের হতে হবে')
      .max(80, 'নাম সর্বোচ্চ ৮০ অক্ষরের হতে পারে'),
    email: z
      .string()
      .trim()
      .min(1, 'ইমেইল লিখুন')
      .email('সঠিক ইমেইল ঠিকানা লিখুন'),
    password: z
      .string()
      .min(8, 'পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে')
      .regex(/[A-Za-z]/, 'কমপক্ষে একটি ইংরেজি অক্ষর থাকতে হবে')
      .regex(/[0-9]/, 'কমপক্ষে একটি সংখ্যা থাকতে হবে'),
    confirmPassword: z.string().min(1, 'পাসওয়ার্ড নিশ্চিত করুন'),
    acceptGuidelines: z.literal(true, {
      errorMap: () => ({ message: 'কমিউনিটি নীতিমালা মেনে নিতে হবে' }),
    }),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'দুটি পাসওয়ার্ড মেলেনি',
    path: ['confirmPassword'],
  });

export const forgotPasswordSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, 'ইমেইল লিখুন')
    .email('সঠিক ইমেইল ঠিকানা লিখুন'),
});

export const fullOnboardingSchema = z.object({
  fullName: z
    .string()
    .trim()
    .min(2, 'পূর্ণ নাম কমপক্ষে ২ অক্ষরের হতে হবে')
    .max(80, 'নাম সর্বোচ্চ ৮০ অক্ষরের হতে পারে'),
  username: z
    .string()
    .trim()
    .min(3, 'ইউজারনেম কমপক্ষে ৩ অক্ষরের হতে হবে')
    .max(30, 'ইউজারনেম সর্বোচ্চ ৩০ অক্ষরের হতে পারে')
    .regex(
      /^[a-zA-Z0-9._-]+$/,
      'শুধু ইংরেজি অক্ষর, সংখ্যা, ডট, আন্ডারস্কোর ও হাইফেন ব্যবহার করুন'
    ),
  bio: z
    .string()
    .trim()
    .max(240, 'বায়ো সর্বোচ্চ ২৪০ অক্ষরের হতে পারে')
    .optional()
    .default(''),
  interests: z
    .array(z.string())
    .min(1, 'কমপক্ষে ১টি পাঠ্য আগ্রহ নির্বাচন করুন'),
  favoriteGenres: z
    .array(z.string())
    .min(1, 'কমপক্ষে ১টি প্রিয় বইয়ের ধারা নির্বাচন করুন'),
  location: z.string().trim().max(80).optional().default(''),
  dateOfBirth: z.string().optional().default(''),
  acceptGuidelines: z.literal(true, {
    errorMap: () => ({ message: 'কমিউনিটি নীতিমালায় সম্মতি দিন' }),
  }),
});
