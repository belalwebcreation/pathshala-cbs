import { Router } from 'express';
import { MEMBER_STATUS, PERMISSIONS, ROLES } from '../constants/index.js';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { requirePermission, requireRoles } from '../middlewares/rbac.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { adminService } from '../services/admin.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  adminCommunityGroupListQuerySchema,
  adminPaginationQuerySchema,
  analyticsQuerySchema,
  announcementCreateSchema,
  announcementUpdateSchema,
  auditLogQuerySchema,
  categoryCreateSchema,
  categoryReorderSchema,
  categoryUpdateSchema,
  communitySettingsUpdateSchema,
  contentListQuerySchema,
  memberListQuerySchema,
  memberRoleSchema,
  memberStatusSchema,
  moderationReasonSchema,
  reportListQuerySchema,
  reportReviewSchema,
} from '../validators/admin.validator.js';

const router = Router();

// Every admin route requires authentication; each area then checks its
// permission. No route here exposes private message content.
router.use(requireAuth);

const ip = (req) => req.ip || '';

// Dashboard & analytics
router.get(
  '/dashboard',
  requireRoles(ROLES.SUPER_ADMIN, ROLES.ADMIN, ROLES.MODERATOR, ROLES.CONTENT_MODERATOR, ROLES.COMMUNITY_MANAGER),
  asyncHandler(async (_req, res) => {
    res.json(await adminService.dashboardStats());
  })
);

router.get(
  '/analytics',
  requireRoles(ROLES.SUPER_ADMIN, ROLES.ADMIN),
  validate(analyticsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await adminService.analytics(req.query.days));
  })
);

// Members
router.get(
  '/members',
  requirePermission(PERMISSIONS.MANAGE_MEMBERS),
  validate(memberListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await adminService.listMembers(req.query));
  })
);

for (const [path, status] of [
  ['approve', MEMBER_STATUS.ACTIVE],
  ['suspend', MEMBER_STATUS.SUSPENDED],
  ['restore', MEMBER_STATUS.ACTIVE],
  ['ban', MEMBER_STATUS.BANNED],
]) {
  router.post(
    `/members/:id/${path}`,
    requirePermission(PERMISSIONS.MANAGE_MEMBERS),
    validate(memberStatusSchema),
    asyncHandler(async (req, res) => {
      const member = await adminService.transitionMemberStatus(
        req.user,
        req.params.id,
        status,
        req.body.reason,
        ip(req)
      );
      res.json({ member });
    })
  );
}

router.patch(
  '/members/:id/role',
  requireRoles(ROLES.SUPER_ADMIN),
  validate(memberRoleSchema),
  asyncHandler(async (req, res) => {
    const member = await adminService.changeMemberRole(
      req.user,
      req.params.id,
      req.body.role,
      req.body.reason,
      ip(req)
    );
    res.json({ member });
  })
);

// Posts moderation
router.get(
  '/posts',
  requirePermission(PERMISSIONS.MODERATE_CONTENT),
  validate(contentListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await adminService.listPosts(req.query));
  })
);

for (const action of ['remove', 'restore', 'pin', 'unpin']) {
  router.post(
    `/posts/:id/${action}`,
    requirePermission(PERMISSIONS.MODERATE_CONTENT),
    validate(moderationReasonSchema),
    asyncHandler(async (req, res) => {
      const post = await adminService.moderatePost(req.user, req.params.id, action, req.body.reason, ip(req));
      res.json({ post });
    })
  );
}

// Comments moderation
router.get(
  '/comments',
  requirePermission(PERMISSIONS.MODERATE_CONTENT),
  validate(contentListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await adminService.listComments(req.query));
  })
);

for (const action of ['remove', 'restore']) {
  router.post(
    `/comments/:id/${action}`,
    requirePermission(PERMISSIONS.MODERATE_CONTENT),
    validate(moderationReasonSchema),
    asyncHandler(async (req, res) => {
      const comment = await adminService.moderateComment(req.user, req.params.id, action, req.body.reason, ip(req));
      res.json({ comment });
    })
  );
}

// Community groups (dedicated admin list incl. private/removed)
router.get(
  '/community-groups',
  requirePermission(PERMISSIONS.MODERATE_CONTENT),
  validate(adminCommunityGroupListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await adminService.listCommunityGroups(req.query));
  })
);

// Reports (member creation lives at POST /api/v1/reports)
router.get(
  '/reports',
  requirePermission(PERMISSIONS.MODERATE_CONTENT),
  validate(reportListQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await adminService.listReports(req.query));
  })
);

for (const [path, status] of [
  ['resolve', 'resolved'],
  ['dismiss', 'dismissed'],
]) {
  router.post(
    `/reports/:id/${path}`,
    requirePermission(PERMISSIONS.MODERATE_CONTENT),
    validate(reportReviewSchema),
    asyncHandler(async (req, res) => {
      const report = await adminService.reviewReport(
        req.user,
        req.params.id,
        status,
        req.body.resolutionNote,
        ip(req)
      );
      res.json({ report });
    })
  );
}

// Categories
router.get(
  '/categories',
  requirePermission(PERMISSIONS.MANAGE_SETTINGS),
  asyncHandler(async (_req, res) => {
    res.json(await adminService.listCategories());
  })
);

router.post(
  '/categories',
  requirePermission(PERMISSIONS.MANAGE_SETTINGS),
  validate(categoryCreateSchema),
  asyncHandler(async (req, res) => {
    const category = await adminService.createCategory(req.user, req.body, ip(req));
    res.status(201).json({ category });
  })
);

router.post(
  '/categories/reorder',
  requirePermission(PERMISSIONS.MANAGE_SETTINGS),
  validate(categoryReorderSchema),
  asyncHandler(async (req, res) => {
    res.json(await adminService.reorderCategories(req.user, req.body.items, ip(req)));
  })
);

router.patch(
  '/categories/:id',
  requirePermission(PERMISSIONS.MANAGE_SETTINGS),
  validate(categoryUpdateSchema),
  asyncHandler(async (req, res) => {
    const category = await adminService.updateCategory(req.user, req.params.id, req.body, ip(req));
    res.json({ category });
  })
);

router.post(
  '/categories/:id/toggle',
  requirePermission(PERMISSIONS.MANAGE_SETTINGS),
  asyncHandler(async (req, res) => {
    const category = await adminService.toggleCategory(req.user, req.params.id, ip(req));
    res.json({ category });
  })
);

router.delete(
  '/categories/:id',
  requirePermission(PERMISSIONS.MANAGE_SETTINGS),
  asyncHandler(async (req, res) => {
    res.json(await adminService.deleteCategory(req.user, req.params.id, ip(req)));
  })
);

// Announcements
router.get(
  '/announcements',
  requirePermission(PERMISSIONS.PIN_ANNOUNCEMENTS),
  validate(adminPaginationQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await adminService.listAnnouncements(req.query));
  })
);

router.post(
  '/announcements',
  requirePermission(PERMISSIONS.PIN_ANNOUNCEMENTS),
  validate(announcementCreateSchema),
  asyncHandler(async (req, res) => {
    const announcement = await adminService.createAnnouncement(req.user, req.body, ip(req));
    res.status(201).json({ announcement });
  })
);

router.patch(
  '/announcements/:id',
  requirePermission(PERMISSIONS.PIN_ANNOUNCEMENTS),
  validate(announcementUpdateSchema),
  asyncHandler(async (req, res) => {
    const announcement = await adminService.updateAnnouncement(req.user, req.params.id, req.body, ip(req));
    res.json({ announcement });
  })
);

router.post(
  '/announcements/:id/pin',
  requirePermission(PERMISSIONS.PIN_ANNOUNCEMENTS),
  asyncHandler(async (req, res) => {
    const announcement = await adminService.toggleAnnouncementPin(req.user, req.params.id, ip(req));
    res.json({ announcement });
  })
);

router.delete(
  '/announcements/:id',
  requirePermission(PERMISSIONS.PIN_ANNOUNCEMENTS),
  asyncHandler(async (req, res) => {
    res.json(await adminService.deleteAnnouncement(req.user, req.params.id, ip(req)));
  })
);

// Community settings
router.get(
  '/settings',
  requirePermission(PERMISSIONS.MANAGE_SETTINGS),
  asyncHandler(async (_req, res) => {
    res.json({ settings: await adminService.getSettings() });
  })
);

router.patch(
  '/settings',
  requirePermission(PERMISSIONS.MANAGE_SETTINGS),
  validate(communitySettingsUpdateSchema),
  asyncHandler(async (req, res) => {
    const settings = await adminService.updateSettings(req.user, req.body, ip(req));
    res.json({ settings });
  })
);

// Audit & moderation logs
router.get(
  '/audit-logs',
  requirePermission(PERMISSIONS.VIEW_AUDIT_LOGS),
  validate(auditLogQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await adminService.listAuditLogs(req.query));
  })
);

router.get(
  '/moderation-actions',
  requirePermission(PERMISSIONS.MODERATE_CONTENT),
  validate(adminPaginationQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await adminService.listModerationActions(req.query));
  })
);

export default router;
