import { z } from 'zod';

export const onboardingSchema = z.object({
  fullName: z.string().trim().min(2, 'পূর্ণ নাম কমপক্ষে ২ অক্ষরের হতে হবে').max(80),
  username: z
    .string()
    .trim()
    .min(3, 'ইউজারনেম কমপক্ষে ৩ অক্ষরের হতে হবে')
    .max(30)
    .regex(/^[a-zA-Z0-9._-]+$/, 'শুধু ইংরেজি অক্ষর, সংখ্যা, ডট, আন্ডারস্কোর ও হাইফেন ব্যবহার করুন'),
  bio: z.string().trim().max(240, 'বায়ো সর্বোচ্চ ২৪০ অক্ষরের হতে পারে').optional().default(''),
  location: z.string().trim().max(80).optional().default(''),
  interests: z.array(z.string()).default([]),
  favoriteGenres: z.array(z.string()).default([]),
});

export const postSchema = z.object({
  content: z.string().trim().min(1, 'পোস্টের লেখা ফাঁকা রাখা যাবে না').max(5000),
  postType: z.enum(['general', 'discussion', 'review', 'question', 'quote', 'announcement']).default('general'),
  category: z.string().min(1, 'একটি ক্যাটাগরি নির্বাচন করুন'),
  visibility: z.enum(['public', 'members', 'followers']).default('public'),
});
