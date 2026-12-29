import mongoose from 'mongoose';

export const POST_TYPES = ['general', 'discussion', 'review', 'question', 'quote', 'announcement'];
export const POST_VISIBILITIES = ['public', 'members', 'followers'];
// 'pending' = community-group post awaiting admin/mod approval. The
// public create/update validators only accept draft|published, so a
// pending post can only be created/approved through the group API.
export const POST_STATUSES = ['draft', 'published', 'pending'];

const postSchema = new mongoose.Schema(
  {
    authorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    content: {
      type: String,
      required: true,
      trim: true,
      maxlength: 5000,
    },
    mediaIds: {
      type: [{ type: mongoose.Schema.Types.ObjectId, ref: 'PostMedia' }],
      default: [],
    },
    postType: {
      type: String,
      enum: POST_TYPES,
      default: 'general',
      index: true,
    },
    category: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      index: true,
    },
    visibility: {
      type: String,
      enum: POST_VISIBILITIES,
      default: 'public',
      index: true,
    },
    status: {
      type: String,
      enum: POST_STATUSES,
      default: 'published',
      index: true,
    },
    bookMeta: {
      title: { type: String, trim: true, maxlength: 160 },
      bookAuthor: { type: String, trim: true, maxlength: 120 },
      rating: { type: Number, min: 1, max: 5 },
    },
    isPinned: { type: Boolean, default: false, index: true },
    // Community group this post belongs to (null = main feed post).
    // Private-group posts are gated on active membership in
    // feedAccess.service.js everywhere a post can surface.
    groupId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'CommunityGroup',
      default: null,
      index: true,
    },
    // Denormalized copy of the group's privacy (null for non-group
    // posts), kept in sync on group create-post / privacy change and
    // backfilled at boot for legacy rows. Lets feed/search/saved
    // queries filter group posts in-query instead of fetching every
    // public group id (see feedAccess.groupVisibilityConditionForViewer).
    // Missing/null on a group post = treated as private in list
    // surfaces until backfilled (privacy-safe direction).
    groupPrivacy: {
      type: String,
      enum: ['public', 'private', null],
      default: null,
      index: true,
    },
    pinnedInGroup: { type: Boolean, default: false, index: true },
    reactionCounts: {
      like: { type: Number, default: 0, min: 0 },
      love: { type: Number, default: 0, min: 0 },
      care: { type: Number, default: 0, min: 0 },
      haha: { type: Number, default: 0, min: 0 },
      wow: { type: Number, default: 0, min: 0 },
      sad: { type: Number, default: 0, min: 0 },
      insightful: { type: Number, default: 0, min: 0 },
    },
    totalReactions: { type: Number, default: 0, min: 0, index: true },
    commentCount: { type: Number, default: 0, min: 0 },
    shareCount: { type: Number, default: 0, min: 0 },
    deletedAt: { type: Date, default: null, index: true },
  },
  { timestamps: true }
);

postSchema.index({ status: 1, deletedAt: 1, isPinned: -1, createdAt: -1, _id: -1 });
// Feed visibility branches + keyset pagination (isPinned, createdAt, _id)
postSchema.index({ status: 1, deletedAt: 1, visibility: 1, isPinned: -1, createdAt: -1, _id: -1 });
// Author feeds (mine / drafts / authorId filter / following)
postSchema.index({ authorId: 1, status: 1, deletedAt: 1, createdAt: -1, _id: -1 });
// Popular feed keyset pagination (totalReactions, createdAt, _id)
postSchema.index({ status: 1, deletedAt: 1, totalReactions: -1, createdAt: -1, _id: -1 });
postSchema.index({ category: 1, status: 1, deletedAt: 1, isPinned: -1, createdAt: -1, _id: -1 });
// postType-filtered feed (mirrors the category compound above)
postSchema.index({ postType: 1, status: 1, deletedAt: 1, isPinned: -1, createdAt: -1, _id: -1 });
// Latest feed: pure recency sort, pinned posts get no boost
postSchema.index({ status: 1, deletedAt: 1, createdAt: -1, _id: -1 });
postSchema.index({ groupId: 1, status: 1, deletedAt: 1, pinnedInGroup: -1, createdAt: -1, _id: -1 });
postSchema.index({ status: 1, deletedAt: 1, groupPrivacy: 1, isPinned: -1, createdAt: -1, _id: -1 });
postSchema.index({ content: 'text', 'bookMeta.title': 'text', 'bookMeta.bookAuthor': 'text' });

export const Post = mongoose.model('Post', postSchema);
