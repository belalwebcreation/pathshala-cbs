import { z } from 'zod';

export const googleAuthSchema = z.object({
  idToken: z.string().min(20, 'Valid Google ID token is required'),
});

// Android app sign-in handoff (PKCE-style): challenge/verifier are
// base64url SHA-256 values generated inside the app.
export const appAuthCodeSchema = z.object({
  codeChallenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/, 'Valid code challenge is required'),
});

export const appAuthExchangeSchema = z.object({
  code: z.string().min(20).max(128),
  codeVerifier: z.string().regex(/^[A-Za-z0-9_-]{43,128}$/, 'Valid code verifier is required'),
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
    error: 'Community guidelines must be accepted',
  }),
});

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email address is required'),
  password: z.string().min(1, 'Password is required').max(128),
});

const strongPassword = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(128)
  .regex(/[A-Za-z]/, 'Password must contain at least one letter')
  .regex(/[0-9]/, 'Password must contain at least one number');

export const forgotPasswordSchema = z.object({
  email: z.string().trim().email('Valid email address is required'),
});

export const resetPasswordSchema = z.object({
  token: z.string().trim().min(20).max(512),
  password: strongPassword,
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: strongPassword,
});

// Account deletion is destructive: the member must type DELETE and,
// when the account has a password, prove it. OAuth-only accounts
// confirm with the typed word alone (they have no password to prove).
export const deleteAccountSchema = z.object({
  confirm: z.literal('DELETE'),
  password: z.string().max(128).optional().default(''),
});
