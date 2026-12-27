import { Bookmark } from '../models/Bookmark.js';
import { Follow } from '../models/Follow.js';
import { Post } from '../models/Post.js';
import { Reaction } from '../models/Reaction.js';
import { User } from '../models/User.js';
import { ROLES } from '../constants/index.js';
import { ApiError } from '../utils/ApiError.js';

const MODERATOR_ROLES = new Set([
  ROLES.SUPER_ADMIN,
  ROLES.ADMIN,
  ROLES.MODERATOR,
  ROLES.CONTENT_MODERATOR,
]);

export const postService = {
  async listFeed({ viewerId = null, category = '', postType = '', feed = 'all', page = 1, limit = 12 }) {
    const filter = { deletedAt: null, status: 'published' };

    if (!viewerId) {
      filter.visibility = 'public';
    }
    if (category) filter.category = category;
    if (postType) filter.postType = postType;

    if (feed === 'mine' && viewerId) {
      filter.authorId = viewerId;
    } else if (feed === 'following' && viewerId) {
      const follows = await Follow.find({ followerId: viewerId }).select('followingId').lean();
      filter.authorId = { $in: follows.map((f) => f.followingId) };
    } else if (feed === 'saved' && viewerId) {
      const saved = await Bookmark.find({ userId: viewerId }).select('postId').lean();
      filter._id = { $in: saved.map((b) => b.postId) };
    }

    const sortSpec =
      feed === 'popular'
        ? { totalReactions: -1, createdAt: -1 }
        : { isPinned: -1, createdAt: -1 };

    const skip = (page - 1) * limit;
    const [items, total] = await Promise.all([
      Post.find(filter)
        .populate('authorId', 'fullName username avatarUrl role')
        .sort(sortSpec)
        .skip(skip)
        .limit(limit)
        .lean(),
      Post.countDocuments(filter),
    ]);

    return { items, page, limit, total, hasMore: skip + items.length < total };
  },

  async createPost(authorId, data) {
    const post = await Post.create({
      authorId,
      content: data.content,
      postType: data.postType,
      category: data.category,
      visibility: data.visibility,
      status: data.status,
      mediaIds: data.mediaIds || [],
      ...(data.bookMeta ? { bookMeta: data.bookMeta } : {}),
    });

    if (data.status === 'published') {
      await User.updateOne({ _id: authorId }, { $inc: { 'stats.postsCount': 1 } });
    }

    return post;
  },

  async getPostById(postId, viewerId = null) {
    const post = await Post.findOne({ _id: postId, deletedAt: null })
      .populate('authorId', 'fullName username avatarUrl role')
      .lean();

    if (!post) throw ApiError.notFound('Post not found', 'POST_NOT_FOUND');

    if (post.status === 'draft' && String(post.authorId._id) !== String(viewerId)) {
      throw ApiError.forbidden('You do not have access to this draft');
    }

    return post;
  },

  async updatePost(postId, user, updates) {
    const post = await Post.findOne({ _id: postId, deletedAt: null });
    if (!post) throw ApiError.notFound('Post not found');

    if (String(post.authorId) !== String(user.id) && !MODERATOR_ROLES.has(user.role)) {
      throw ApiError.forbidden('Only the author or a moderator can edit this post');
    }

    const allowed = ['content', 'category', 'visibility', 'status'];
    for (const key of allowed) {
      if (updates[key] !== undefined) post[key] = updates[key];
    }

    await post.save();
    return post;
  },

  async deletePost(postId, user) {
    const post = await Post.findOne({ _id: postId, deletedAt: null });
    if (!post) throw ApiError.notFound('Post not found');

    if (String(post.authorId) !== String(user.id) && !MODERATOR_ROLES.has(user.role)) {
      throw ApiError.forbidden('Only the author or a moderator can delete this post');
    }

    post.deletedAt = new Date();
    await post.save();
    if (post.status === 'published') {
      await User.updateOne({ _id: post.authorId }, { $inc: { 'stats.postsCount': -1 } });
    }
    return { deleted: true };
  },

  async togglePin(postId, user) {
    if (!MODERATOR_ROLES.has(user.role)) {
      throw ApiError.forbidden('Moderator permissions required to pin posts');
    }
    const post = await Post.findOne({ _id: postId, deletedAt: null });
    if (!post) throw ApiError.notFound('Post not found');
    post.isPinned = !post.isPinned;
    await post.save();
    return { isPinned: post.isPinned };
  },

  /**
   * Atomic reaction toggle/change/remove.
   * Enforces 1 active reaction per (postId, userId) via unique index.
   */
  async toggleReaction(postId, userId, type) {
    const post = await Post.exists({ _id: postId, deletedAt: null });
    if (!post) throw ApiError.notFound('Post not found');

    const existing = await Reaction.findOne({ postId, userId });
    if (existing) {
      if (existing.type === type) {
        await existing.deleteOne();
        await Post.updateOne(
          { _id: postId },
          { $inc: { [`reactionCounts.${type}`]: -1, totalReactions: -1 } }
        );
        return { reaction: null };
      }

      const prevType = existing.type;
      existing.type = type;
      await existing.save();
      await Post.updateOne(
        { _id: postId },
        { $inc: { [`reactionCounts.${prevType}`]: -1, [`reactionCounts.${type}`]: 1 } }
      );
      return { reaction: type };
    }

    await Reaction.create({ postId, userId, type });
    await Post.updateOne(
      { _id: postId },
      { $inc: { [`reactionCounts.${type}`]: 1, totalReactions: 1 } }
    );
    return { reaction: type };
  },

  async toggleBookmark(postId, userId) {
    const postExists = await Post.exists({ _id: postId, deletedAt: null });
    if (!postExists) throw ApiError.notFound('Post not found');

    const removed = await Bookmark.findOneAndDelete({ postId, userId });
    if (removed) return { bookmarked: false };

    await Bookmark.create({ postId, userId });
    return { bookmarked: true };
  },
};
