import { Router } from 'express';
import { optionalAuth, requireAuth } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { ChallengeParticipation } from '../models/ChallengeParticipation.js';
import { CommunityChallenge } from '../models/CommunityChallenge.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  postIdParamsSchema,
  updateChallengeProgressSchema,
} from '../validators/social.validator.js';

const router = Router();

/**
 * Active challenges. When the viewer is signed in, their own
 * participation (joined / progress / completedAt) is merged in, so a
 * page reload keeps the joined state instead of resetting every
 * challenge to "Join Challenge" with progress 0.
 */
router.get(
  '/',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const items = await CommunityChallenge.find({ isActive: true })
      .sort({ deadline: 1 })
      .lean();

    if (!req.user || items.length === 0) {
      return res.json({
        items: items.map((item) => ({ ...item, joined: false, progress: 0, completedAt: null })),
      });
    }

    const participations = await ChallengeParticipation.find({
      userId: req.user.id,
      challengeId: { $in: items.map((item) => item._id) },
    })
      .select('challengeId progress completedAt')
      .lean();
    const byChallenge = new Map(
      participations.map((p) => [String(p.challengeId), p])
    );

    return res.json({
      items: items.map((item) => {
        const participation = byChallenge.get(String(item._id));
        return {
          ...item,
          joined: Boolean(participation),
          progress: participation?.progress ?? 0,
          completedAt: participation?.completedAt ?? null,
        };
      }),
    });
  })
);

/** Toggle join/leave. Duplicate-key races resolve to joined:true. */
router.post(
  '/:id/join',
  requireAuth,
  validate(postIdParamsSchema, 'params'),
  asyncHandler(async (req, res) => {
    const challenge = await CommunityChallenge.findOne({ _id: req.params.id, isActive: true });
    if (!challenge) throw ApiError.notFound('Challenge not found');

    const removed = await ChallengeParticipation.findOneAndDelete({
      challengeId: challenge._id,
      userId: req.user.id,
    });

    if (removed) {
      // Guarded decrement: the counter can never go negative even if
      // it had drifted below the real participation count.
      await CommunityChallenge.updateOne(
        { _id: challenge._id, participantsCount: { $gt: 0 } },
        { $inc: { participantsCount: -1 } }
      );
      return res.json({ joined: false, progress: 0, completedAt: null });
    }

    try {
      const participation = await ChallengeParticipation.create({
        challengeId: challenge._id,
        userId: req.user.id,
        progress: 0,
      });
      await CommunityChallenge.updateOne(
        { _id: challenge._id },
        { $inc: { participantsCount: 1 } }
      );
      return res.status(201).json({
        joined: true,
        progress: participation.progress,
        completedAt: participation.completedAt ?? null,
      });
    } catch (error) {
      // A concurrent join (double tap / second tab) already created
      // the participation — that is success, not a 500, and the
      // counter was already incremented by the winning request.
      if (error?.code === 11000) {
        const existing = await ChallengeParticipation.findOne({
          challengeId: challenge._id,
          userId: req.user.id,
        }).lean();
        return res.json({
          joined: true,
          progress: existing?.progress ?? 0,
          completedAt: existing?.completedAt ?? null,
        });
      }
      throw error;
    }
  })
);

router.patch(
  '/:id/progress',
  requireAuth,
  validate(postIdParamsSchema, 'params'),
  validate(updateChallengeProgressSchema),
  asyncHandler(async (req, res) => {
    const challenge = await CommunityChallenge.findById(req.params.id).lean();
    if (!challenge) throw ApiError.notFound('Challenge not found');

    const capped = Math.min(challenge.target, Math.max(0, req.body.progress));
    const participation = await ChallengeParticipation.findOneAndUpdate(
      { challengeId: challenge._id, userId: req.user.id },
      {
        $set: {
          progress: capped,
          completedAt: capped >= challenge.target ? new Date() : null,
        },
      },
      { new: true }
    ).lean();

    if (!participation) {
      throw ApiError.badRequest('Join this challenge before updating progress');
    }
    res.json({ participation });
  })
);

export default router;
