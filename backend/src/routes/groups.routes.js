import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { groupAddMembersRateLimiter, groupCreateRateLimiter, uploadRateLimiter } from '../middlewares/rateLimit.middleware.js';
import { uploadProfileImage } from '../middlewares/upload.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { messagingService } from '../services/messaging.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  addGroupMembersSchema,
  createGroupSchema,
  groupMemberRoleSchema,
  groupPhotoSchema,
  updateGroupSchema,
} from '../validators/messaging.validator.js';

const router = Router();

router.use(requireAuth);

router.post(
  '/',
  groupCreateRateLimiter,
  validate(createGroupSchema),
  asyncHandler(async (req, res) => {
    const group = await messagingService.createGroup(req.user.id, req.body);
    res.status(201).json({ group });
  })
);

router.patch(
  '/:id',
  validate(updateGroupSchema),
  asyncHandler(async (req, res) => {
    const group = await messagingService.updateGroup(req.params.id, req.user.id, req.body);
    res.json({ group });
  })
);

router.post(
  '/:id/members',
  groupAddMembersRateLimiter,
  validate(addGroupMembersSchema),
  asyncHandler(async (req, res) => {
    const result = await messagingService.addGroupMembers(
      req.params.id,
      req.user.id,
      req.body.memberIds
    );
    res.json(result);
  })
);

router.delete(
  '/:id/members/:userId',
  asyncHandler(async (req, res) => {
    const result = await messagingService.removeGroupMember(
      req.params.id,
      req.user.id,
      req.params.userId
    );
    res.json(result);
  })
);

// Promote/demote: PATCH /groups/:id/members/:userId/role { role: 'admin'|'member' }
router.patch(
  '/:id/members/:userId/role',
  validate(groupMemberRoleSchema),
  asyncHandler(async (req, res) => {
    const result = await messagingService.setGroupMemberRole(
      req.params.id,
      req.user.id,
      req.params.userId,
      req.body.role
    );
    res.json(result);
  })
);

export default router;

// Leave the group (last admin auto-transfers adminship to the oldest
// remaining participant).
router.post(
  '/:id/leave',
  asyncHandler(async (req, res) => {
    const result = await messagingService.leaveGroup(req.params.id, req.user.id);
    res.json(result);
  })
);

// Group photo: multipart image (any single file field) or JSON
// { avatarUrl: 'https://…' } / { avatarUrl: '' } to clear. Admin only.
router.patch(
  '/:id/photo',
  uploadRateLimiter,
  uploadProfileImage,
  asyncHandler(async (req, res) => {
    const file = req.files?.[0] || null;
    let avatarUrl;
    if (!file) {
      const parsed = groupPhotoSchema.safeParse(req.body || {});
      if (!parsed.success) {
        return res.status(400).json({
          error: 'Validation failed',
          code: 'VALIDATION_ERROR',
          details: parsed.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        });
      }
      avatarUrl = parsed.data.avatarUrl;
    }
    const group = await messagingService.updateGroupPhoto(req.params.id, req.user.id, {
      file,
      avatarUrl,
    });
    return res.json({ group });
  })
);
