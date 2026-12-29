import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.middleware.js';
import {
  groupAddMembersRateLimiter,
  groupCreateRateLimiter,
  postCreateRateLimiter,
  reportRateLimiter,
  uploadRateLimiter,
} from '../middlewares/rateLimit.middleware.js';
import { uploadProfileImage } from '../middlewares/upload.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { communityGroupService } from '../services/communityGroup.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  communityGroupMembersQuerySchema,
  communityGroupPostsQuerySchema,
  createCommunityGroupPostSchema,
  createCommunityGroupSchema,
  inviteCommunityGroupSchema,
  listCommunityGroupsQuerySchema,
  pinCommunityGroupPostSchema,
  reportCommunityGroupSchema,
  transferCommunityGroupOwnershipSchema,
  updateCommunityGroupMemberSchema,
  updateCommunityGroupSchema,
} from '../validators/communityGroup.validator.js';

const router = Router();

router.use(requireAuth);

router.post(
  '/',
  groupCreateRateLimiter,
  validate(createCommunityGroupSchema),
  asyncHandler(async (req, res) => {
    const group = await communityGroupService.createGroup(req.user, req.body);
    res.status(201).json({ group });
  })
);

router.get(
  '/',
  validate(listCommunityGroupsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(await communityGroupService.listGroups(req.user, req.query));
  })
);

router.get(
  '/:slug',
  asyncHandler(async (req, res) => {
    res.json(await communityGroupService.getGroup(req.user, req.params.slug));
  })
);

router.patch(
  '/:slug',
  validate(updateCommunityGroupSchema),
  asyncHandler(async (req, res) => {
    res.json(await communityGroupService.updateGroup(req.user, req.params.slug, req.body));
  })
);

// Cover upload: multipart image (any single file field), owner/admin
// only; stored on Cloudinary under pathshala-cbs/community-groups/.
router.post(
  '/:slug/cover',
  uploadRateLimiter,
  uploadProfileImage,
  asyncHandler(async (req, res) => {
    const file = Array.isArray(req.files) ? req.files[0] : req.file;
    const result = await communityGroupService.uploadGroupCover(req.user, req.params.slug, file);
    res.status(201).json(result);
  })
);

router.delete(
  '/:slug',
  asyncHandler(async (req, res) => {
    res.json(await communityGroupService.deleteGroup(req.user, req.params.slug));
  })
);

router.post(
  '/:slug/join',
  asyncHandler(async (req, res) => {
    res.json(await communityGroupService.joinGroup(req.user, req.params.slug));
  })
);

router.post(
  '/:slug/accept-invite',
  asyncHandler(async (req, res) => {
    res.json(await communityGroupService.acceptInvite(req.user, req.params.slug));
  })
);

router.post(
  '/:slug/report',
  reportRateLimiter,
  validate(reportCommunityGroupSchema),
  asyncHandler(async (req, res) => {
    const result = await communityGroupService.reportGroup(req.user, req.params.slug, req.body);
    res.status(201).json(result);
  })
);

router.post(
  '/:slug/posts/:postId/report',
  reportRateLimiter,
  validate(reportCommunityGroupSchema),
  asyncHandler(async (req, res) => {
    const result = await communityGroupService.reportGroupPost(
      req.user,
      req.params.slug,
      req.params.postId,
      req.body
    );
    res.status(201).json(result);
  })
);

router.post(
  '/:slug/leave',
  asyncHandler(async (req, res) => {
    res.json(await communityGroupService.leaveGroup(req.user, req.params.slug));
  })
);

router.post(
  '/:slug/transfer-ownership',
  validate(transferCommunityGroupOwnershipSchema),
  asyncHandler(async (req, res) => {
    res.json(
      await communityGroupService.transferOwnership(
        req.user,
        req.params.slug,
        req.body.userId
      )
    );
  })
);

router.post(
  '/:slug/invite',
  groupAddMembersRateLimiter,
  validate(inviteCommunityGroupSchema),
  asyncHandler(async (req, res) => {
    res.json(
      await communityGroupService.inviteMembers(req.user, req.params.slug, req.body.userIds)
    );
  })
);

router.get(
  '/:slug/members',
  validate(communityGroupMembersQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(
      await communityGroupService.listMembers(req.user, req.params.slug, req.query)
    );
  })
);

router.patch(
  '/:slug/members/:userId',
  validate(updateCommunityGroupMemberSchema),
  asyncHandler(async (req, res) => {
    res.json(
      await communityGroupService.updateMember(
        req.user,
        req.params.slug,
        req.params.userId,
        req.body
      )
    );
  })
);

router.delete(
  '/:slug/members/:userId',
  asyncHandler(async (req, res) => {
    res.json(
      await communityGroupService.removeMember(
        req.user,
        req.params.slug,
        req.params.userId
      )
    );
  })
);

router.get(
  '/:slug/posts',
  validate(communityGroupPostsQuerySchema, 'query'),
  asyncHandler(async (req, res) => {
    res.json(
      await communityGroupService.listPosts(req.user, req.params.slug, req.query)
    );
  })
);

router.post(
  '/:slug/posts',
  postCreateRateLimiter,
  validate(createCommunityGroupPostSchema),
  asyncHandler(async (req, res) => {
    const result = await communityGroupService.createGroupPost(
      req.user,
      req.params.slug,
      req.body
    );
    res.status(201).json(result);
  })
);

router.patch(
  '/:slug/posts/:postId/pin',
  validate(pinCommunityGroupPostSchema),
  asyncHandler(async (req, res) => {
    res.json(
      await communityGroupService.pinGroupPost(
        req.user,
        req.params.slug,
        req.params.postId,
        req.body.pinned
      )
    );
  })
);

router.post(
  '/:slug/posts/:postId/approve',
  asyncHandler(async (req, res) => {
    res.json(
      await communityGroupService.approveGroupPost(
        req.user,
        req.params.slug,
        req.params.postId
      )
    );
  })
);

router.post(
  '/:slug/posts/:postId/reject',
  asyncHandler(async (req, res) => {
    res.json(
      await communityGroupService.rejectGroupPost(
        req.user,
        req.params.slug,
        req.params.postId
      )
    );
  })
);

export default router;
