import { z } from 'zod';

export const googleAuthSchema = z.object({
  idToken: z.string().min(20, 'Valid Google ID token is required'),
});

export const facebookAuthSchema = z.object({
  accessToken: z.string().min(20, 'Valid Facebook access token is required'),
});

export const facebookCodeAuthSchema = z.object({
  code: z.string().min(10, 'Valid Facebook login code is required').max(2048),
  redirectUri: z.string().url('Valid redirect URI is required').max(2048),
});

export const registerSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(80),
  email: z.string().trim().email('Valid email address is required'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128)
    .regex(/[A-Za-z]/, 'Password must contain at least one letter')
    .regex(/[0-9]/, 'Password must contain at least one number'),
  acceptGuidelines: z.literal(true, {
    errorMap: () => ({ message: 'Community guidelines must be accepted' }),
  }),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email address is required'),
  password: z.string().min(1, 'Password is required').max(128),
});
