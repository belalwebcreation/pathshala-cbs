import mongoose from 'mongoose';

const communityChallengeSchema = new mongoose.Schema(
  {
    titleBn: { type: String, required: true, trim: true, maxlength: 140 },
    titleEn: { type: String, required: true, trim: true, maxlength: 140 },
    descriptionBn: { type: String, trim: true, maxlength: 1000, default: '' },
    descriptionEn: { type: String, trim: true, maxlength: 1000, default: '' },
    type: { type: String, enum: ['monthly', 'review', 'goal'], default: 'monthly' },
    target: { type: Number, required: true, min: 1, max: 365 },
    unitBn: { type: String, default: 'বই' },
    unitEn: { type: String, default: 'books' },
    deadline: { type: Date, required: true },
    participantsCount: { type: Number, default: 0, min: 0 },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

export const CommunityChallenge = mongoose.model('CommunityChallenge', communityChallengeSchema);
