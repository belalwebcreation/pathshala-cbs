/**
 * Static RBAC definition mirroring backend/src/constants/index.js
 * (ROLE_PERMISSIONS / ROLE_DEFINITIONS / PERMISSION_DEFINITIONS, 6 roles).
 * The backend enforces these server-side; this copy only drives the
 * admin roles matrix UI. There is no backend endpoint to edit the
 * matrix, so the page renders it read-only.
 */
export const RBAC_PERMISSIONS = [
  { key: 'manage_roles', bn: 'রোল ব্যবস্থাপনা', en: 'Manage roles' },
  { key: 'manage_settings', bn: 'সেটিংস ব্যবস্থাপনা', en: 'Manage settings' },
  { key: 'manage_members', bn: 'সদস্য ব্যবস্থাপনা', en: 'Manage members' },
  { key: 'moderate_content', bn: 'কন্টেন্ট মডারেশন', en: 'Moderate content' },
  { key: 'pin_announcements', bn: 'ঘোষণা পিন', en: 'Pin announcements' },
  { key: 'view_audit_logs', bn: 'অডিট লগ দেখা', en: 'View audit logs' },
  { key: 'create_posts', bn: 'পোস্ট তৈরি', en: 'Create posts' },
];

export const RBAC_ROLES_MATRIX = [
  {
    role: 'super_admin',
    labelBn: 'সুপার অ্যাডমিন',
    labelEn: 'Super Admin',
    description: 'Full access including role management',
    permissions: [
      'manage_roles',
      'manage_settings',
      'manage_members',
      'moderate_content',
      'pin_announcements',
      'view_audit_logs',
      'create_posts',
    ],
  },
  {
    role: 'admin',
    labelBn: 'অ্যাডমিন',
    labelEn: 'Admin',
    description: 'Community, member and content management',
    permissions: [
      'manage_settings',
      'manage_members',
      'moderate_content',
      'pin_announcements',
      'view_audit_logs',
      'create_posts',
    ],
  },
  {
    role: 'moderator',
    labelBn: 'মডারেটর',
    labelEn: 'Moderator',
    description: 'Member and content moderation',
    permissions: ['manage_members', 'moderate_content', 'view_audit_logs', 'create_posts'],
  },
  {
    role: 'content_moderator',
    labelBn: 'কন্টেন্ট মডারেটর',
    labelEn: 'Content Moderator',
    description: 'Post and comment moderation',
    permissions: ['moderate_content', 'create_posts'],
  },
  {
    role: 'community_manager',
    labelBn: 'কমিউনিটি ম্যানেজার',
    labelEn: 'Community Manager',
    description: 'Announcements and community engagement',
    permissions: ['pin_announcements', 'create_posts'],
  },
  {
    role: 'member',
    labelBn: 'সদস্য',
    labelEn: 'Member',
    description: 'Regular community member',
    permissions: ['create_posts'],
  },
];

export const ROLE_LABELS = Object.fromEntries(
  RBAC_ROLES_MATRIX.map((r) => [r.role, { bn: r.labelBn, en: r.labelEn }])
);
