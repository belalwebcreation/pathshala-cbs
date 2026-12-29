export const ROLES = Object.freeze({
  SUPER_ADMIN: 'super_admin',
  ADMIN: 'admin',
  MODERATOR: 'moderator',
  CONTENT_MODERATOR: 'content_moderator',
  COMMUNITY_MANAGER: 'community_manager',
  MEMBER: 'member',
});

export const ALL_ROLES = Object.freeze(Object.values(ROLES));

// Moderation hierarchy: an actor may only change the status of a
// member ranked strictly below them (a moderator must not ban an
// admin, an admin must not ban another admin). Super admins may act
// on anyone except themself.
export const ROLE_RANK = Object.freeze({
  [ROLES.SUPER_ADMIN]: 5,
  [ROLES.ADMIN]: 4,
  [ROLES.MODERATOR]: 3,
  [ROLES.CONTENT_MODERATOR]: 2,
  [ROLES.COMMUNITY_MANAGER]: 1,
  [ROLES.MEMBER]: 0,
});

export function canModerateMember(actorRole, targetRole) {
  if (actorRole === ROLES.SUPER_ADMIN) return true;
  return (ROLE_RANK[actorRole] ?? -1) > (ROLE_RANK[targetRole] ?? 0);
}

export const MEMBER_STATUS = Object.freeze({
  PENDING: 'pending',
  ACTIVE: 'active',
  SUSPENDED: 'suspended',
  BANNED: 'banned',
});

export const ALL_MEMBER_STATUSES = Object.freeze(Object.values(MEMBER_STATUS));

export const COOKIE_NAMES = Object.freeze({
  ACCESS_TOKEN: 'pcbs_access',
  REFRESH_TOKEN: 'pcbs_refresh',
});

export const PERMISSIONS = Object.freeze({
  MANAGE_ROLES: 'manage_roles',
  MANAGE_SETTINGS: 'manage_settings',
  MANAGE_MEMBERS: 'manage_members',
  MODERATE_CONTENT: 'moderate_content',
  PIN_ANNOUNCEMENTS: 'pin_announcements',
  VIEW_AUDIT_LOGS: 'view_audit_logs',
  CREATE_POSTS: 'create_posts',
});

export const ROLE_PERMISSIONS = Object.freeze({
  [ROLES.SUPER_ADMIN]: Object.values(PERMISSIONS),
  [ROLES.ADMIN]: [
    PERMISSIONS.MANAGE_SETTINGS,
    PERMISSIONS.MANAGE_MEMBERS,
    PERMISSIONS.MODERATE_CONTENT,
    PERMISSIONS.PIN_ANNOUNCEMENTS,
    PERMISSIONS.VIEW_AUDIT_LOGS,
    PERMISSIONS.CREATE_POSTS,
  ],
  [ROLES.MODERATOR]: [
    PERMISSIONS.MANAGE_MEMBERS,
    PERMISSIONS.MODERATE_CONTENT,
    PERMISSIONS.VIEW_AUDIT_LOGS,
    PERMISSIONS.CREATE_POSTS,
  ],
  [ROLES.CONTENT_MODERATOR]: [
    PERMISSIONS.MODERATE_CONTENT,
    PERMISSIONS.CREATE_POSTS,
  ],
  [ROLES.COMMUNITY_MANAGER]: [
    PERMISSIONS.PIN_ANNOUNCEMENTS,
    PERMISSIONS.CREATE_POSTS,
  ],
  [ROLES.MEMBER]: [PERMISSIONS.CREATE_POSTS],
});

// Phase 11 — RBAC seed definitions (6 roles). Keep in sync with ROLE_PERMISSIONS.
export const ROLE_DEFINITIONS = Object.freeze([
  { key: ROLES.SUPER_ADMIN, nameBn: 'সুপার অ্যাডমিন', nameEn: 'Super Admin', description: 'Full access including role management' },
  { key: ROLES.ADMIN, nameBn: 'অ্যাডমিন', nameEn: 'Admin', description: 'Community, member and content management' },
  { key: ROLES.MODERATOR, nameBn: 'মডারেটর', nameEn: 'Moderator', description: 'Member and content moderation' },
  { key: ROLES.CONTENT_MODERATOR, nameBn: 'কন্টেন্ট মডারেটর', nameEn: 'Content Moderator', description: 'Post and comment moderation' },
  { key: ROLES.COMMUNITY_MANAGER, nameBn: 'কমিউনিটি ম্যানেজার', nameEn: 'Community Manager', description: 'Announcements and community engagement' },
  { key: ROLES.MEMBER, nameBn: 'সদস্য', nameEn: 'Member', description: 'Regular community member' },
]);

export const PERMISSION_DEFINITIONS = Object.freeze([
  { key: PERMISSIONS.MANAGE_ROLES, nameBn: 'রোল ব্যবস্থাপনা', nameEn: 'Manage roles', category: 'admin' },
  { key: PERMISSIONS.MANAGE_SETTINGS, nameBn: 'সেটিংস ব্যবস্থাপনা', nameEn: 'Manage settings', category: 'admin' },
  { key: PERMISSIONS.MANAGE_MEMBERS, nameBn: 'সদস্য ব্যবস্থাপনা', nameEn: 'Manage members', category: 'members' },
  { key: PERMISSIONS.MODERATE_CONTENT, nameBn: 'কন্টেন্ট মডারেশন', nameEn: 'Moderate content', category: 'content' },
  { key: PERMISSIONS.PIN_ANNOUNCEMENTS, nameBn: 'ঘোষণা পিন', nameEn: 'Pin announcements', category: 'content' },
  { key: PERMISSIONS.VIEW_AUDIT_LOGS, nameBn: 'অডিট লগ দেখা', nameEn: 'View audit logs', category: 'admin' },
  { key: PERMISSIONS.CREATE_POSTS, nameBn: 'পোস্ট তৈরি', nameEn: 'Create posts', category: 'content' },
]);

export const ADMIN_ROLES = Object.freeze([
  ROLES.SUPER_ADMIN,
  ROLES.ADMIN,
  ROLES.MODERATOR,
  ROLES.CONTENT_MODERATOR,
  ROLES.COMMUNITY_MANAGER,
]);

// Route/brand words nobody may claim as a username (profile URLs are
// /members/:username, and several collide with API/page paths).
export const RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'api', 'auth', 'login', 'logout', 'register',
  'signup', 'signin', 'profile', 'settings', 'members', 'member', 'users',
  'user', 'me', 'check-username', 'pathshala', 'pathshala-cbs', 'support',
  'help', 'moderator', 'mod', 'official', 'system', 'root', 'null',
  'undefined', 'feed', 'messages', 'notifications', 'search', 'reviews',
  'reading-lists', 'groups', 'posts', 'comments', 'about', 'privacy',
  'terms', 'guidelines',
]);
