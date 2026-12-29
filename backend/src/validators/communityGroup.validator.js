import { z } from 'zod';
import {
  COMMUNITY_GROUP_MEMBER_STATUSES,
  COMMUNITY_GROUP_NOTIFICATION_SETTINGS,
  COMMUNITY_GROUP_ROLES,
} from '../models/CommunityGroupMember.js';
import { COMMUNITY_GROUP_PRIVACIES } from '../models/CommunityGroup.js';
import { POST_TYPES } from '../models/Post.js';
import { REPORT_REASONS } from '../models/Report.js';
import { bookMetaSchema, objectIdSchema, postMediaInputSchema } from './social.validator.js';

export const communityGroupSlugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(90)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Slug must be lowercase letters, numbers and hyphens');

const httpsUrlOrEmpty = z
  .string()
  .url()
  .max(600)
  .refine((u) => u.startsWith('https://'), 'Image URL must use https')
  .or(z.literal(''));

// A client-supplied cover publicId is only ever a Cloudinary id inside
// the community-groups folder (uploaded via POST /:slug/cover or a
// pre-create upload into the same folder). Anything else — another
// member's profile/post/review image — is rejected here and again in
// the service, so it can never be registered for later deletion (IDOR).
export const COMMUNITY_GROUP_COVER_PUBLIC_ID_PATTERN =
  /^pathshala-cbs\/community-groups\/[A-Za-z0-9_\/-]+$/;

const coverPublicIdSchema = z
  .string()
  .trim()
  .max(300)
  .regex(COMMUNITY_GROUP_COVER_PUBLIC_ID_PATTERN, 'Invalid cover publicId')
  .or(z.literal(''));

/** coverUrl must actually contain the publicId it claims to own. */
function coverPairRefinement(v, ctx) {
  if (v.coverPublicId && !(v.coverUrl || '').includes(v.coverPublicId)) {
    ctx.addIssue({
      code: 'custom',
      path: ['coverPublicId'],
      message: 'Cover publicId does not match cover URL',
    });
  }
}

export const createCommunityGroupSchema = z
  .object({
    name: z.string().trim().min(3).max(80),
    slug: communityGroupSlugSchema.optional(),
    description: z.string().trim().max(2000).optional().default(''),
    coverUrl: httpsUrlOrEmpty.optional().default(''),
    coverPublicId: coverPublicIdSchema.optional().default(''),
    privacy: z.enum(COMMUNITY_GROUP_PRIVACIES).default('public'),
    rules: z.string().trim().max(5000).optional().default(''),
    postApproval: z.boolean().optional().default(false),
  })
  .superRefine(coverPairRefinement);

export const updateCommunityGroupSchema = z
  .object({
    name: z.string().trim().min(3).max(80).optional(),
    description: z.string().trim().max(2000).optional(),
    coverUrl: httpsUrlOrEmpty.optional(),
    coverPublicId: coverPublicIdSchema.optional(),
    privacy: z.enum(COMMUNITY_GROUP_PRIVACIES).optional(),
    rules: z.string().trim().max(5000).optional(),
    postApproval: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'No updates provided' })
  // When both halves are sent they must match; a lone coverPublicId is
  // checked against the stored coverUrl in the service.
  .superRefine((v, ctx) => {
    if (v.coverUrl !== undefined) coverPairRefinement(v, ctx);
  });

export const listCommunityGroupsQuerySchema = z.object({
  scope: z.enum(['mine', 'discover']).optional(),
  q: z.string().trim().max(100).optional().default(''),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const communityGroupMembersQuerySchema = z.object({
  status: z.enum(COMMUNITY_GROUP_MEMBER_STATUSES).optional(),
  q: z.string().trim().max(100).optional().default(''),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const updateCommunityGroupMemberSchema = z
  .object({
    role: z.enum(COMMUNITY_GROUP_ROLES).optional(),
    status: z.enum(COMMUNITY_GROUP_MEMBER_STATUSES).optional(),
    notificationSetting: z.enum(COMMUNITY_GROUP_NOTIFICATION_SETTINGS).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: 'No updates provided' });

export const inviteCommunityGroupSchema = z.object({
  userIds: z.array(objectIdSchema).min(1).max(50),
});

export const createCommunityGroupPostSchema = z.object({
  content: z.string().trim().min(1).max(5000),
  postType: z.enum(POST_TYPES).default('general'),
  category: z.string().trim().toLowerCase().min(1).max(60).default('general'),
  mediaIds: z.array(objectIdSchema).max(4).optional().default([]),
  media: z.array(postMediaInputSchema).max(4).optional().default([]),
  bookMeta: bookMetaSchema.optional(),
});

export const communityGroupPostsQuerySchema = z.object({
  status: z.enum(['published', 'pending']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const pinCommunityGroupPostSchema = z.object({
  pinned: z.boolean().optional(),
});

export const transferCommunityGroupOwnershipSchema = z.object({
  userId: objectIdSchema,
});

export const reportCommunityGroupSchema = z.object({
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().max(1000).optional().default(''),
});
