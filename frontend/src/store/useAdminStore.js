import { create } from 'zustand';
import { adminApi, storageApi } from '@/services/api';
import { RBAC_ROLES_MATRIX } from '@/constants/rbac';

/**
 * Admin state backed by /api/v1/admin/* (Phase 12). Starts empty;
 * pages call the load* actions and render Skeleton / EmptyState /
 * error. The RBAC matrix is a static definition mirroring the backend
 * (no endpoint edits it), so toggleRolePermission is intentionally
 * absent — the roles page is read-only.
 */
export const useAdminStore = create((set, get) => ({
  members: [],
  posts: [],
  comments: [],
  reports: [],
  moderationHistory: [],
  categories: [],
  announcements: [],
  rolesMatrix: RBAC_ROLES_MATRIX,
  auditLogs: [],
  dashboard: null,
  analytics: null,
  isLoading: false,
  error: null,

  // Messaging/storage admin config has no dedicated backend endpoint;
  // messagingEnabled is part of community settings (see below), the
  // rest stays local UI state and is labelled as such in the pages.
  messagingConfig: {
    messagingEnabled: true,
    groupCreationAllowed: 'all_active_members',
    maxFileSizeMB: 25,
    allowedFormats: ['jpeg', 'png', 'webp', 'mp4', 'webm', 'mp3', 'm4a', 'ogg', 'pdf', 'docx', 'xlsx', 'pptx', 'txt'],
  },
  storageConfig: {
    primaryProvider: 'google_drive',
    fallbackProvider: 'none',
    requireUserConsentForFallback: true,
    driveScope: 'drive.file',
  },
  storageProviders: [],
  communitySettings: null,

  loadDashboard: async () => {
    set({ isLoading: true, error: null });
    try {
      const dashboard = await adminApi.dashboard();
      set({ dashboard, isLoading: false });
      return dashboard;
    } catch (error) {
      set({ isLoading: false, error });
      throw error;
    }
  },

  loadAnalytics: async (days = 30) => {
    const analytics = await adminApi.analytics(days);
    set({ analytics });
    return analytics;
  },

  loadMembers: async (params = {}) => {
    set({ isLoading: true, error: null });
    try {
      const { items } = await adminApi.listMembers({ page: 1, limit: 100, ...params });
      set({ members: items, isLoading: false });
      return items;
    } catch (error) {
      set({ isLoading: false, error });
      throw error;
    }
  },

  loadPosts: async (params = {}) => {
    const { items } = await adminApi.listPosts({ page: 1, limit: 100, ...params });
    set({ posts: items });
    return items;
  },

  loadComments: async (params = {}) => {
    const { items } = await adminApi.listComments({ page: 1, limit: 100, ...params });
    set({ comments: items });
    return items;
  },

  loadReports: async (params = {}) => {
    const { items } = await adminApi.listReports({ page: 1, limit: 100, ...params });
    set({ reports: items });
    return items;
  },

  loadModerationHistory: async (params = {}) => {
    const { items } = await adminApi.listModerationActions({ page: 1, limit: 100, ...params });
    set({ moderationHistory: items });
    return items;
  },

  loadCategories: async () => {
    const items = await adminApi.listCategories();
    set({ categories: items });
    return items;
  },

  loadAnnouncements: async (params = {}) => {
    const { items } = await adminApi.listAnnouncements({ page: 1, limit: 100, ...params });
    set({ announcements: items });
    return items;
  },

  loadAuditLogs: async (params = {}) => {
    const { items } = await adminApi.listAuditLogs({ page: 1, limit: 100, ...params });
    set({ auditLogs: items });
    return items;
  },

  loadSettings: async () => {
    const settings = await adminApi.getSettings();
    set((state) => ({
      communitySettings: settings,
      messagingConfig: {
        ...state.messagingConfig,
        messagingEnabled: settings.messagingEnabled !== false,
      },
    }));
    return settings;
  },

  loadStorageProviders: async () => {
    const providers = await storageApi.providers();
    set({ storageProviders: providers });
    return providers;
  },

  updateMemberStatus: async (memberId, status, reason = '') => {
    const member = get().members.find((m) => m.id === memberId);
    const action =
      status === 'suspended'
        ? 'suspend'
        : status === 'banned'
          ? 'ban'
          : member?.status === 'pending'
            ? 'approve'
            : 'restore';
    const updated = await adminApi.memberAction(memberId, action, reason);
    set((state) => ({
      members: state.members.map((m) => (m.id === memberId ? updated : m)),
    }));
    return updated;
  },

  updateMemberRole: async (memberId, role, reason = '') => {
    const updated = await adminApi.changeMemberRole(memberId, role, reason);
    set((state) => ({
      members: state.members.map((m) => (m.id === memberId ? updated : m)),
    }));
    return updated;
  },

  moderatePost: async (postId, action, reason = '') => {
    const post = await adminApi.moderatePost(postId, action, reason);
    set((state) => ({
      posts: state.posts.map((p) =>
        p.id === postId ? { ...p, isPinned: post.isPinned, deletedAt: post.deletedAt } : p
      ),
    }));
    return post;
  },

  deleteAdminComment: async (commentId, reason = '') => {
    await adminApi.moderateComment(commentId, 'remove', reason);
    set((state) => ({
      comments: state.comments.map((c) =>
        c.id === commentId ? { ...c, removed: true, content: '' } : c
      ),
    }));
  },

  restoreAdminComment: async (commentId, reason = '') => {
    const comment = await adminApi.moderateComment(commentId, 'restore', reason);
    set((state) => ({
      comments: state.comments.map((c) => (c.id === commentId ? comment : c)),
    }));
    return comment;
  },

  updateReport: async (reportId, { status, moderatorNote }) => {
    // Backend review only supports resolve/dismiss; 'reviewing' has no endpoint.
    if (status !== 'resolved' && status !== 'dismissed') {
      throw { status: 400, message: 'Report can only be resolved or dismissed.' };
    }
    const report = await adminApi.reviewReport(
      reportId,
      status === 'resolved' ? 'resolve' : 'dismiss',
      moderatorNote || ''
    );
    set((state) => ({
      reports: state.reports.map((r) => (r.id === reportId ? report : r)),
    }));
    return report;
  },

  addCategory: async ({ nameBn, nameEn, slug }) => {
    const category = await adminApi.createCategory({
      slug,
      nameBn,
      nameEn,
      order: get().categories.length + 1,
      isActive: true,
    });
    set((state) => ({ categories: [...state.categories, category] }));
    return category;
  },

  toggleCategoryActive: async (slug) => {
    const category = get().categories.find((c) => c.slug === slug);
    if (!category) return null;
    const updated = await adminApi.toggleCategory(category.id);
    set((state) => ({
      categories: state.categories.map((c) => (c.id === updated.id ? updated : c)),
    }));
    return updated;
  },

  moveCategory: async (slug, direction) => {
    const categories = [...get().categories].sort((a, b) => a.order - b.order);
    const idx = categories.findIndex((c) => c.slug === slug);
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (idx === -1 || targetIdx < 0 || targetIdx >= categories.length) return null;
    [categories[idx], categories[targetIdx]] = [categories[targetIdx], categories[idx]];
    const items = categories.map((c, i) => ({ id: c.id, order: i + 1 }));
    const updated = await adminApi.reorderCategories(items);
    set({ categories: updated });
    return updated;
  },

  deleteCategory: async (slug) => {
    const category = get().categories.find((c) => c.slug === slug);
    if (!category) return null;
    await adminApi.deleteCategory(category.id);
    set((state) => ({
      categories: state.categories.filter((c) => c.id !== category.id),
    }));
    return category;
  },

  addAnnouncement: async ({ title, body, pinned, status, scheduledFor }) => {
    const announcement = await adminApi.createAnnouncement({
      titleBn: title,
      bodyBn: body,
      isPinned: Boolean(pinned),
      status: status || 'draft',
      ...(status === 'scheduled' && scheduledFor
        ? { scheduledAt: new Date(scheduledFor).toISOString() }
        : {}),
    });
    set((state) => ({ announcements: [announcement, ...state.announcements] }));
    return announcement;
  },

  toggleAnnouncementPin: async (id) => {
    const updated = await adminApi.toggleAnnouncementPin(id);
    set((state) => ({
      announcements: state.announcements.map((a) => (a.id === id ? updated : a)),
    }));
    return updated;
  },

  deleteAnnouncement: async (id) => {
    await adminApi.deleteAnnouncement(id);
    set((state) => ({
      announcements: state.announcements.filter((a) => a.id !== id),
    }));
  },

  updateMessagingConfig: async (patch) => {
    if (patch.messagingEnabled !== undefined) {
      const settings = await adminApi.updateSettings({
        messagingEnabled: patch.messagingEnabled,
      });
      set({ communitySettings: settings });
    }
    set((state) => ({
      messagingConfig: { ...state.messagingConfig, ...patch },
    }));
  },

  updateStorageConfig: (patch) => {
    // No backend endpoint for provider config; local UI state only.
    set((state) => ({
      storageConfig: { ...state.storageConfig, ...patch },
    }));
  },

  updateCommunitySettings: async (patch) => {
    const settings = await adminApi.updateSettings(patch);
    set({ communitySettings: settings });
    return settings;
  },
}));
