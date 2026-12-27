import mongoose from 'mongoose';

const challengeParticipationSchema = new mongoose.Schema(
  {
    challengeId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CommunityChallenge',
      required: true,
      index: true,
    },
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    progress: { type: Number, default: 0, min: 0 },
    completedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

challengeParticipationSchema.index({ challengeId: 1, userId: 1 }, { unique: true });

export const ChallengeParticipation = mongoose.model(
  'ChallengeParticipation',
  challengeParticipationSchema
);
