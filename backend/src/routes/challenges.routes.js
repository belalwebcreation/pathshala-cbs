import { Router } from 'express';
import { requireAuth } from '../middlewares/auth.middleware.js';
import { validate } from '../middlewares/validate.middleware.js';
import { ChallengeParticipation } from '../models/ChallengeParticipation.js';
import { CommunityChallenge } from '../models/CommunityChallenge.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { updateChallengeProgressSchema } from '../validators/social.validator.js';

const router = Router();

router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const items = await CommunityChallenge.find({ isActive: true })
      .sort({ deadline: 1 })
      .lean();
    res.json({ items });
  })
);

router.post(
  '/:id/join',
  requireAuth,
  asyncHandler(async (req, res) => {
    const challenge = await CommunityChallenge.findOne({ _id: req.params.id, isActive: true });
    if (!challenge) throw ApiError.notFound('Challenge not found');

    const removed = await ChallengeParticipation.findOneAndDelete({
      challengeId: challenge._id,
      userId: req.user.id,
    });

    if (removed) {
      await CommunityChallenge.updateOne(
        { _id: challenge._id },
        { $inc: { participantsCount: -1 } }
      );
      return res.json({ joined: false });
    }

    await ChallengeParticipation.create({
      challengeId: challenge._id,
      userId: req.user.id,
      progress: 0,
    });
    await CommunityChallenge.updateOne(
      { _id: challenge._id },
      { $inc: { participantsCount: 1 } }
    );
    return res.status(201).json({ joined: true });
  })
);

router.patch(
  '/:id/progress',
  requireAuth,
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
