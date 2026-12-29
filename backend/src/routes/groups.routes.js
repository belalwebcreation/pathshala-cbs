import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { groupAddMembersRateLimiter, groupCreateRateLimiter } from '../middlewares/rateLimit.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { messagingService } from '../services/messaging.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  addGroupMembersSchema,
  createGroupSchema,
  groupMemberRoleSchema,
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
