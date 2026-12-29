import { z } from 'zod';
import { POST_TYPES, POST_VISIBILITIES } from '../models/Post.js';

// 'pending' (group post approval) is deliberately NOT client-settable
// through the main post API; only the community-group API creates or
// approves pending posts.
export const CLIENT_POST_STATUSES = ['draft', 'published'];
import { REACTION_TYPES } from '../models/Reaction.js';
import { SHELF_KEYS } from '../models/ReadingList.js';

export const objectIdSchema = z
  .string()
  .regex(/^[0-9a-fA-F]{24}$/, 'Invalid identifier format');

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(80).optional(),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3)
    .max(30)
    .regex(/^[a-z0-9._-]+$/)
    .optional(),
  bio: z.string().trim().max(240).optional(),
  location: z.string().trim().max(80).optional(),
  // https only: a profile image URL is rendered as <img src> for every
  // visitor, so javascript:/data:/plain-http values must not be stored.
  avatarUrl: z
    .string()
    .url()
    .max(500)
    .refine((u) => u.startsWith('https://'), 'Image URL must use https')
    .or(z.literal(''))
    .optional(),
  coverUrl: z
    .string()
    .url()
    .max(500)
    .refine((u) => u.startsWith('https://'), 'Image URL must use https')
    .or(z.literal(''))
    .optional(),
  interests: z.array(z.string().trim().max(40)).max(15).optional(),
  favoriteGenres: z.array(z.string().trim().max(40)).max(15).optional(),
  onboardingCompleted: z.boolean().optional(),
  acceptGuidelines: z.boolean().optional(),
});

export const updateUserSettingsSchema = z.object({
  showLocation: z.boolean().optional(),
  showReadingLists: z.boolean().optional(),
  allowMessages: z.boolean().optional(),
  showOnlineStatus: z.boolean().optional(),
  showLastSeen: z.boolean().optional(),
  readReceipts: z.boolean().optional(),
});

export const bookMetaSchema = z.object({
  title: z.string().trim().min(1).max(160),
  bookAuthor: z.string().trim().min(1).max(120),
  rating: z.coerce.number().int().min(1).max(5),
});

// Legacy media[] form: already-uploaded Cloudinary images referenced by
// publicId. Ownership is still verified server-side against PostMedia.
export const postMediaInputSchema = z.object({
  url: z
    .string()
    .url()
    .max(600)
    .refine((u) => u.startsWith('https://res.cloudinary.com/'), 'Media URL must be Cloudinary'),
  publicId: z
    .string()
    .trim()
    .max(300)
    .regex(/^pathshala-cbs\/posts\/[A-Za-z0-9_\/-]+$/, 'Invalid media publicId'),
  mimeType: z.string().trim().max(60).optional().default('image/jpeg'),
  sizeBytes: z.coerce.number().int().min(1).max(10 * 1024 * 1024).optional().default(1),
  // Clients may send explicit null for unknown dimensions.
  width: z.coerce.number().int().positive().nullish(),
  height: z.coerce.number().int().positive().nullish(),
  alt: z.string().trim().max(200).optional().default(''),
});

export const createPostSchema = z.object({
  content: z.string().trim().min(1).max(5000),
  postType: z.enum(POST_TYPES).default('general'),
  category: z.string().trim().toLowerCase().min(1).max(60),
  visibility: z.enum(POST_VISIBILITIES).default('public'),
  status: z.enum(CLIENT_POST_STATUSES).default('published'),
  mediaIds: z.array(objectIdSchema).max(4).optional().default([]),
  media: z.array(postMediaInputSchema).max(4).optional().default([]),
  bookMeta: bookMetaSchema.optional(),
});

export const updatePostSchema = z.object({
  content: z.string().trim().min(1).max(5000).optional(),
  postType: z.enum(POST_TYPES).optional(),
  category: z.string().trim().toLowerCase().min(1).max(60).optional(),
  visibility: z.enum(POST_VISIBILITIES).optional(),
  status: z.enum(CLIENT_POST_STATUSES).optional(),
  // No defaults here: absent mediaIds/media means "leave media untouched",
  // while an explicit empty array removes every attached image.
  mediaIds: z.array(objectIdSchema).max(4).optional(),
  media: z.array(postMediaInputSchema).max(4).optional(),
  // Partial edit merged over the stored bookMeta; null clears it.
  bookMeta: bookMetaSchema.partial().nullable().optional(),
});

export const reactionSchema = z.object({
  type: z.enum(REACTION_TYPES),
});

export const createCommentSchema = z.object({
  content: z.string().trim().min(1).max(2000),
});

export const createReviewSchema = z.object({
  bookTitle: z.string().trim().min(1).max(160),
  bookAuthor: z.string().trim().min(1).max(120),
  genre: z.string().trim().toLowerCase().min(1).max(60),
  rating: z.coerce.number().int().min(1).max(5),
  review: z.string().trim().min(10).max(5000),
  readingExperience: z.string().trim().max(500).optional().default(''),
  coverPublicId: z
    .string()
    .trim()
    .max(300)
    .regex(/^pathshala-cbs\/reviews\/[A-Za-z0-9_\/-]+$/, 'Invalid cover publicId')
    .or(z.literal(''))
    .optional()
    .default(''),
  coverUrl: z.string().url().max(500).refine((u) => u.startsWith('https://'), 'Cover URL must use https').or(z.literal('')).optional(),
});

export const readingListItemSchema = z.object({
  shelf: z.enum(SHELF_KEYS),
  title: z.string().trim().min(1).max(160),
  author: z.string().trim().min(1).max(120),
  genre: z.string().trim().toLowerCase().max(60).default('novel'),
});

export const moveReadingListItemSchema = z.object({
  shelf: z.enum(SHELF_KEYS),
});

export const updateChallengeProgressSchema = z.object({
  progress: z.coerce.number().int().min(0).max(365),
});

export const FEED_TYPES = ['all', 'latest', 'popular', 'mine', 'following', 'saved', 'drafts'];

export const feedQuerySchema = z.object({
  feed: z.enum(FEED_TYPES).default('all'),
  // Single category or comma-separated list (category=a,b,c)
  category: z.string().trim().toLowerCase().max(300).optional().default(''),
  postType: z.enum(POST_TYPES).optional(),
  authorId: objectIdSchema.optional(),
  cursor: z.string().trim().min(1).max(512).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
});

export const postIdParamsSchema = z.object({
  id: objectIdSchema,
});

export const commentsQuerySchema = z.object({
  cursor: z.string().trim().min(1).max(512).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const reactionsQuerySchema = z.object({
  cursor: z.string().trim().min(1).max(512).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
  type: z.enum(REACTION_TYPES).optional(),
});

export const checkUsernameQuerySchema = z.object({
  username: z.string().trim().min(1).max(60),
});

// Profile sub-resources (reading lists / reviews / followers /
// following): cursor preferred, page kept for simple clients.
export const profileListQuerySchema = z.object({
  cursor: z.string().trim().min(1).max(512).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const userReadingListsQuerySchema = profileListQuerySchema.extend({
  shelf: z.enum(SHELF_KEYS).optional(),
});

export const userReviewsQuerySchema = profileListQuerySchema.extend({
  genre: z.string().trim().toLowerCase().max(60).optional(),
});

export const profileMediaKindParamsSchema = z.object({
  kind: z.enum(['avatar', 'cover']),
});

export const searchQuerySchema = z.object({
  q: z.string().trim().max(100).optional().default(''),
  limit: z.coerce.number().int().min(1).max(20).default(8),
});

export const reviewsQuerySchema = z.object({
  authorId: z.string().trim().min(1).max(60).optional(),
  cursor: z.string().trim().min(1).max(512).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(12),
  genre: z.string().trim().toLowerCase().max(60).optional(),
  q: z.string().trim().max(100).optional(),
});

export const readingPartnersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(1000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(24),
  tab: z.enum(['recommended', 'followsYou', 'follows_you', 'follows-you', 'matched']).optional(),
  filter: z.enum(['recommended', 'followsYou', 'follows_you', 'follows-you', 'matched']).optional(),
  genre: z.string().trim().max(80).optional().default(''),
  interest: z.string().trim().max(80).optional().default(''),
  location: z.string().trim().max(80).optional().default(''),
});
