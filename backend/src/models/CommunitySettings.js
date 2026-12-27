import mongoose from 'mongoose';

const communitySettingsSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, default: 'default', index: true },
    communityNameBn: { type: String, trim: true, maxlength: 120, default: 'পাঠশালা CBS' },
    communityNameEn: { type: String, trim: true, maxlength: 120, default: 'Pathshala CBS' },
    descriptionBn: { type: String, trim: true, maxlength: 1000, default: '' },
    descriptionEn: { type: String, trim: true, maxlength: 1000, default: '' },
    registrationOpen: { type: Boolean, default: true },
    memberApprovalRequired: { type: Boolean, default: false },
    postingEnabled: { type: Boolean, default: true },
    commentsEnabled: { type: Boolean, default: true },
    messagingEnabled: { type: Boolean, default: true },
    maxPostImages: { type: Number, default: 4, min: 0, max: 10 },
    guidelinesUrl: { type: String, trim: true, maxlength: 500, default: '' },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true }
);

export const CommunitySettings = mongoose.model('CommunitySettings', communitySettingsSchema);
