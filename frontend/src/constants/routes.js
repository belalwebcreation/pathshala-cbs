export const ROUTES = {
  // Public
  HOME: '/',
  ABOUT: '/about',
  GUIDELINES: '/guidelines',
  PRIVACY: '/privacy',
  TERMS: '/terms',

  // Auth
  LOGIN: '/login',
  REGISTER: '/register',
  ONBOARDING: '/onboarding',
  FACEBOOK_CALLBACK: '/auth/facebook/callback',
  RESET_PASSWORD: '/reset-password',

  // Member
  FEED: '/feed',
  EXPLORE: '/explore',
  CREATE_POST: '/posts/create',
  POST_DETAIL: '/posts/:id',
  BOOK_REVIEWS: '/reviews',
  READING_LISTS: '/reading-lists',
  DISCUSSIONS: '/discussions',
  CHALLENGES: '/challenges',
  READING_PARTNERS: '/reading-partners',
  COMMUNITY_GROUPS: '/community-groups',
  COMMUNITY_GROUP_DETAIL: '/community-groups/:slug',
  MEMBERS: '/members',
  PROFILE: '/profile',
  MEMBER_PROFILE: '/members/:username',
  EDIT_PROFILE: '/profile/edit',
  SAVED_POSTS: '/saved',
  NOTIFICATIONS: '/notifications',
  SETTINGS: '/settings',
  STORAGE_SETTINGS: '/settings/storage',
  PRIVACY_SETTINGS: '/settings/privacy',

  // Messaging
  MESSAGES: '/messages',
  GROUPS: '/groups',

  // Admin
  ADMIN: '/admin',
  ADMIN_MEMBERS: '/admin/members',
  ADMIN_POSTS: '/admin/posts',
  ADMIN_COMMENTS: '/admin/comments',
  ADMIN_REPORTS: '/admin/reports',
  ADMIN_MODERATION: '/admin/moderation',
  ADMIN_CATEGORIES: '/admin/categories',
  ADMIN_ANNOUNCEMENTS: '/admin/announcements',
  ADMIN_MESSAGING: '/admin/messaging',
  ADMIN_STORAGE: '/admin/storage',
  ADMIN_ROLES: '/admin/roles',
  ADMIN_AUDIT_LOGS: '/admin/audit-logs',
  ADMIN_ANALYTICS: '/admin/analytics',
  ADMIN_SETTINGS: '/admin/settings',
  ADMIN_CONTENT: '/admin/content',
  ADMIN_COMMUNITY_GROUPS: '/admin/community-groups',
};
