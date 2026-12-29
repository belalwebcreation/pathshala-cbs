import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { reportRateLimiter } from '../middlewares/rateLimit.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { adminService } from '../services/admin.service.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { createReportSchema } from '../validators/admin.validator.js';

const router = Router();

// Any signed-in member can report a post, comment or member.
// Admin review lives under /api/v1/admin/reports.
router.post(
  '/',
  requireAuth,
  reportRateLimiter,
  validate(createReportSchema),
  asyncHandler(async (req, res) => {
    const report = await adminService.createReport(req.user.id, req.body);
    res.status(201).json({ report });
  })
);

export default router;
