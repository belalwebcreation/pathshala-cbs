import { Bookmark } from '../models/Bookmark.js';
import { Follow } from '../models/Follow.js';
import { Post } from '../models/Post.js';
import { PostMedia } from '../models/PostMedia.js';
import { cloudinaryProvider } from '../integrations/storage/CloudinaryStorageProvider.js';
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

async function withViewerState(posts, viewerId) {
  const list = Array.isArray(posts) ? posts : [posts];
  if (!viewerId || !list.length) return list.map(p=>({...withMedia(p), myReaction:null, isBookmarked:false}));
  const ids=list.map(p=>p._id);
  const [reactions, bookmarks]=await Promise.all([
    Reaction.find({postId:{$in:ids},userId:viewerId}).select('postId type').lean(),
    Bookmark.find({postId:{$in:ids},userId:viewerId}).select('postId').lean(),
  ]);
  const rMap=new Map(reactions.map(r=>[String(r.postId),r.type]));
  const bSet=new Set(bookmarks.map(b=>String(b.postId)));
  return list.map(p=>({...withMedia(p), myReaction:rMap.get(String(p._id))||null, isBookmarked:bSet.has(String(p._id))}));
}
function withMedia(post) {
  if (!post) return post;
  const media = (post.mediaIds || [])
    .filter((m) => m && typeof m === 'object' && m.url)
    .map((m) => ({ id: m._id, url: m.url, publicId: m.providerFileId, alt: m.alt || '', width: m.width, height: m.height }));
  return { ...post, media, mediaIds: (post.mediaIds || []).map((m) => (m && m._id ? m._id : m)) };
}

export const postService = {
  async uploadPostMedia(files) {
    if (!cloudinaryProvider.isConfigured()) {
      throw ApiError.serviceUnavailable(
        'Cloudinary is not configured on the server. Post photos are unavailable; text posts still work.',
        'CLOUDINARY_NOT_CONFIGURED'
      );
    }
    if (!files?.length) throw ApiError.badRequest('No images uploaded', null, 'NO_IMAGES');
    const uploaded = [];
    try {
      for (const file of files) {
        uploaded.push(await cloudinaryProvider.uploadFile({ buffer: file.buffer }));
      }
    } catch (error) {
      await Promise.allSettled(uploaded.map((u) => cloudinaryProvider.deleteFile(u)));
      throw error;
    }
    return uploaded;
  },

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
        .populate('mediaIds', 'url providerFileId alt width height')
        .sort(sortSpec)
        .skip(skip)
        .limit(limit)
        .lean(),
      Post.countDocuments(filter),
    ]);

    return { items: await withViewerState(items, viewerId), page, limit, total, hasMore: skip + items.length < total };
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

    let media = [];
    if (data.media?.length) {
      const docs = await PostMedia.insertMany(
        data.media.map((m) => ({
          postId: post._id,
          ownerId: authorId,
          provider: 'cloudinary',
          providerFileId: m.publicId,
          url: m.url,
          mimeType: m.mimeType || 'image/jpeg',
          sizeBytes: m.sizeBytes || 1,
          width: m.width,
          height: m.height,
          alt: m.alt || '',
          isPublic: true,
        }))
      );
      post.mediaIds = docs.map((d) => d._id);
      await post.save();
      media = docs.map((d) => ({
        id: d._id, url: d.url, publicId: d.providerFileId, alt: d.alt, width: d.width, height: d.height,
      }));
    }

    if (data.status === 'published') {
      await User.updateOne({ _id: authorId }, { $inc: { 'stats.postsCount': 1 } });
    }

    return { ...post.toObject(), media };
  },

  async getPostById(postId, viewerId = null) {
    const post = await Post.findOne({ _id: postId, deletedAt: null })
      .populate('authorId', 'fullName username avatarUrl role')
      .populate('mediaIds', 'url providerFileId alt width height')
      .lean();

    if (!post) throw ApiError.notFound('Post not found', 'POST_NOT_FOUND');

    if (post.status === 'draft' && String(post.authorId._id) !== String(viewerId)) {
      throw ApiError.forbidden('You do not have access to this draft');
    }

    return (await withViewerState(post, viewerId))[0];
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
    const mediaDocs = await PostMedia.find({ postId: post._id, provider: 'cloudinary' }).lean();
    await Promise.allSettled(
      mediaDocs.map((m) => cloudinaryProvider.deleteFile({ publicId: m.providerFileId }))
    );
    await PostMedia.deleteMany({ postId: post._id });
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
