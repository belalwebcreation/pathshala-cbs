import { z } from 'zod';
import { ALL_MEMBER_STATUSES, ALL_ROLES } from '../constants/index.js';
import { ANNOUNCEMENT_STATUSES } from '../models/Announcement.js';
import {
  REPORT_REASONS,
  REPORT_STATUSES,
  REPORT_TARGET_TYPES,
} from '../models/Report.js';
import { objectIdSchema } from './social.validator.js';

export const adminPaginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional().default(''),
});

export const memberListQuerySchema = adminPaginationQuerySchema.extend({
  status: z.enum(ALL_MEMBER_STATUSES).optional(),
  role: z.enum(ALL_ROLES).optional(),
});

export const memberStatusSchema = z.object({
  reason: z.string().trim().max(1000).optional().default(''),
});

export const memberRoleSchema = z.object({
  role: z.enum(ALL_ROLES),
  reason: z.string().trim().max(1000).optional().default(''),
});

export const contentListQuerySchema = adminPaginationQuerySchema.extend({
  state: z.enum(['all', 'active', 'removed']).default('all'),
  category: z.string().trim().toLowerCase().max(60).optional(),
});

export const moderationReasonSchema = z.object({
  reason: z.string().trim().max(1000).optional().default(''),
});

export const createReportSchema = z.object({
  targetType: z.enum(REPORT_TARGET_TYPES),
  targetId: objectIdSchema,
  reason: z.enum(REPORT_REASONS),
  details: z.string().trim().max(1000).optional().default(''),
});

export const reportListQuerySchema = adminPaginationQuerySchema.extend({
  status: z.enum(REPORT_STATUSES).optional(),
  targetType: z.enum(REPORT_TARGET_TYPES).optional(),
  reason: z.enum(REPORT_REASONS).optional(),
});

export const reportReviewSchema = z.object({
  resolutionNote: z.string().trim().max(1000).optional().default(''),
});

export const categoryCreateSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(1)
    .max(60)
    .regex(/^[a-z0-9-]+$/, 'Slug may contain lowercase letters, numbers and hyphens'),
  nameBn: z.string().trim().min(1).max(80),
  nameEn: z.string().trim().min(1).max(80),
  order: z.coerce.number().int().min(0).max(10000).optional().default(0),
  isActive: z.boolean().optional().default(true),
});

export const categoryUpdateSchema = categoryCreateSchema
  .omit({ slug: true })
  .partial()
  .refine((data) => Object.keys(data).length > 0, 'At least one field is required');

export const categoryReorderSchema = z.object({
  items: z
    .array(
      z.object({
        id: objectIdSchema,
        order: z.coerce.number().int().min(0).max(10000),
      })
    )
    .min(1)
    .max(100),
});

export const announcementCreateSchema = z
  .object({
    titleBn: z.string().trim().min(1).max(160),
    titleEn: z.string().trim().max(160).optional().default(''),
    bodyBn: z.string().trim().min(1).max(5000),
    bodyEn: z.string().trim().max(5000).optional().default(''),
    status: z.enum(ANNOUNCEMENT_STATUSES).optional().default('draft'),
    isPinned: z.boolean().optional().default(false),
    scheduledAt: z.coerce.date().nullable().optional().default(null),
    expiresAt: z.coerce.date().nullable().optional().default(null),
  })
  .refine(
    (data) => data.status !== 'scheduled' || Boolean(data.scheduledAt),
    { message: 'scheduledAt is required for scheduled announcements', path: ['scheduledAt'] }
  );

export const announcementUpdateSchema = z
  .object({
    titleBn: z.string().trim().min(1).max(160).optional(),
    titleEn: z.string().trim().max(160).optional(),
    bodyBn: z.string().trim().min(1).max(5000).optional(),
    bodyEn: z.string().trim().max(5000).optional(),
    status: z.enum(ANNOUNCEMENT_STATUSES).optional(),
    isPinned: z.boolean().optional(),
    scheduledAt: z.coerce.date().nullable().optional(),
    expiresAt: z.coerce.date().nullable().optional(),
  })
  .refine((data) => Object.keys(data).length > 0, 'At least one field is required');

export const communitySettingsUpdateSchema = z
  .object({
    communityNameBn: z.string().trim().min(1).max(120).optional(),
    communityNameEn: z.string().trim().min(1).max(120).optional(),
    descriptionBn: z.string().trim().max(1000).optional(),
    descriptionEn: z.string().trim().max(1000).optional(),
    registrationOpen: z.boolean().optional(),
    memberApprovalRequired: z.boolean().optional(),
    postingEnabled: z.boolean().optional(),
    commentsEnabled: z.boolean().optional(),
    messagingEnabled: z.boolean().optional(),
    maxPostImages: z.coerce.number().int().min(0).max(10).optional(),
    guidelinesUrl: z.string().url().max(500).or(z.literal('')).optional(),
  })
  .refine((data) => Object.keys(data).length > 0, 'At least one field is required');

export const auditLogQuerySchema = adminPaginationQuerySchema.extend({
  action: z.string().trim().max(80).optional(),
  actorId: objectIdSchema.optional(),
  targetType: z.string().trim().max(40).optional(),
});

export const analyticsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
});

export const adminCommunityGroupListQuerySchema = adminPaginationQuerySchema.extend({
  privacy: z.enum(['public', 'private']).optional(),
  state: z.enum(['all', 'active', 'removed']).default('all'),
});
