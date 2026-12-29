import mongoose from 'mongoose';

export const COMMUNITY_GROUP_ROLES = ['owner', 'admin', 'moderator', 'member'];
export const COMMUNITY_GROUP_MEMBER_STATUSES = ['active', 'pending', 'invited', 'banned'];
export const COMMUNITY_GROUP_NOTIFICATION_SETTINGS = ['all', 'highlights', 'off'];

const communityGroupMemberSchema = new mongoose.Schema(
  {
    group: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CommunityGroup',
      required: true,
      index: true,
    },
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    role: {
      type: String,
      enum: COMMUNITY_GROUP_ROLES,
      default: 'member',
    },
    status: {
      type: String,
      enum: COMMUNITY_GROUP_MEMBER_STATUSES,
      default: 'active',
      index: true,
    },
    joinedAt: { type: Date, default: null },
    invitedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    notificationSetting: {
      type: String,
      enum: COMMUNITY_GROUP_NOTIFICATION_SETTINGS,
      default: 'all',
    },
  },
  { timestamps: true }
);

communityGroupMemberSchema.index({ group: 1, user: 1 }, { unique: true });
// Member lists / admin queues (active, pending) per group.
communityGroupMemberSchema.index({ group: 1, status: 1, role: 1, joinedAt: 1, _id: 1 });
// "My groups" + accessible-group lookup for feed privacy.
communityGroupMemberSchema.index({ user: 1, status: 1, group: 1 });
// New-group-post notification fan-out: active members by setting,
// paged with an _id cursor in batches.
communityGroupMemberSchema.index({ group: 1, status: 1, notificationSetting: 1, _id: 1 });

export const CommunityGroupMember = mongoose.model(
  'CommunityGroupMember',
  communityGroupMemberSchema
);
