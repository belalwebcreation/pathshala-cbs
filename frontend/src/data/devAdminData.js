import { DISCUSSION_CATEGORIES } from '@/constants';

/**
 * DEVELOPMENT-ONLY SAMPLE DATA (Phase 6 Admin Dashboard UI preview).
 * Strictly separated for replacement by `/api/v1/admin/*` in Phases 11 & 12.
 *
 * Security invariants enforced by design:
 * - Never includes private message contents.
 * - Never includes member Google OAuth refresh/access tokens.
 */

export const DEV_ADMIN_OVERVIEW_METRICS = {
  totalMembers: 1482,
  activeMembers: 1396,
  pendingMembers: 18,
  suspendedMembers: 6,
  totalPosts: 4218,
  totalComments: 12940,
  totalReactions: 48310,
  newMembersThisWeek: 64,
  reportedContentCount: 9,
};

export const DEV_ACTIVITY_DAILY = [
  { label: 'শনি', posts: 38, comments: 112, activeUsers: 280 },
  { label: 'রবি', posts: 46, comments: 138, activeUsers: 315 },
  { label: 'সোম', posts: 52, comments: 164, activeUsers: 350 },
  { label: 'মঙ্গল', posts: 49, comments: 148, activeUsers: 332 },
  { label: 'বুধ', posts: 61, comments: 185, activeUsers: 398 },
  { label: 'বৃহঃ', posts: 58, comments: 176, activeUsers: 381 },
  { label: 'শুক্র', posts: 74, comments: 229, activeUsers: 462 },
];

export const DEV_ACTIVITY_WEEKLY = [
  { label: 'সপ্তাহ ১', posts: 265, comments: 810, activeUsers: 690 },
  { label: 'সপ্তাহ ২', posts: 312, comments: 942, activeUsers: 765 },
  { label: 'সপ্তাহ ৩', posts: 298, comments: 896, activeUsers: 740 },
  { label: 'সপ্তাহ ৪', posts: 378, comments: 1152, activeUsers: 882 },
];

export const DEV_ACTIVITY_MONTHLY = [
  { label: 'জুলাই', posts: 520, comments: 1620, activeUsers: 840 },
  { label: 'আগস্ট', posts: 610, comments: 1890, activeUsers: 960 },
  { label: 'সেপ্টেঃ', posts: 685, comments: 2110, activeUsers: 1090 },
  { label: 'অক্টোঃ', posts: 740, comments: 2340, activeUsers: 1190 },
  { label: 'নভেঃ', posts: 795, comments: 2490, activeUsers: 1280 },
  { label: 'ডিসেঃ', posts: 868, comments: 2790, activeUsers: 1396 },
];

export const DEV_POST_TYPE_DISTRIBUTION = [
  { name: 'আলোচনা', value: 34, color: '#243B64' },
  { name: 'বই পর্যালোচনা', value: 24, color: '#E8A83E' },
  { name: 'প্রশ্ন', value: 16, color: '#3563A9' },
  { name: 'উদ্ধৃতি', value: 18, color: '#16A34A' },
  { name: 'ঘোষণা', value: 8, color: '#F59E0B' },
];

export const DEV_STORAGE_HEALTH_STATS = [
  { label: 'সফল আপলোড', value: 94, color: '#16A34A' },
  { label: 'কোটা সতর্কতা', value: 3, color: '#F59E0B' },
  { label: 'পারমিশন এরর', value: 2, color: '#DC2626' },
  { label: 'ডিসকানেক্টেড', value: 1, color: '#64748B' },
];

export const DEV_ADMIN_MEMBERS = [
  {
    id: 'm-1',
    fullName: 'আনিকা তাবাসসুম',
    username: 'anika_sahitya',
    role: 'moderator',
    status: 'active',
    joinedAt: '2025-09-04',
    postsCount: 84,
    commentsCount: 312,
    driveConnected: true,
  },
  {
    id: 'm-2',
    fullName: 'ফারহান চৌধুরী',
    username: 'farhan_notes',
    role: 'content_moderator',
    status: 'active',
    joinedAt: '2025-11-20',
    postsCount: 52,
    commentsCount: 204,
    driveConnected: true,
  },
  {
    id: 'm-3',
    fullName: 'রাফি আহমেদ',
    username: 'rafi_reads',
    role: 'admin',
    status: 'active',
    joinedAt: '2026-01-15',
    postsCount: 41,
    commentsCount: 168,
    driveConnected: false,
  },
  {
    id: 'm-4',
    fullName: 'সাদিয়া আফরিন',
    username: 'sadia_poetry',
    role: 'member',
    status: 'pending',
    joinedAt: '2026-12-26',
    postsCount: 0,
    commentsCount: 0,
    driveConnected: false,
  },
  {
    id: 'm-5',
    fullName: 'নাঈমুর রহমান',
    username: 'naimur_lit',
    role: 'member',
    status: 'pending',
    joinedAt: '2026-12-26',
    postsCount: 0,
    commentsCount: 0,
    driveConnected: false,
  },
  {
    id: 'm-6',
    fullName: 'কামরুল হাসান',
    username: 'kamrul_reader',
    role: 'member',
    status: 'suspended',
    joinedAt: '2026-04-11',
    postsCount: 9,
    commentsCount: 27,
    driveConnected: false,
  },
];

export const DEV_ADMIN_COMMENTS = [
  {
    id: 'ac-1',
    authorName: 'তানভীর হাসান',
    postTitle: 'ডিসেম্বর মাসিক পাঠ-চ্যালেঞ্জ',
    content: 'আমি শরৎচন্দ্রের “শ্রীকান্ত” ও মানিক বন্দ্যোপাধ্যায়ের “কুবের” চরিত্র নিয়ে লিখতে চাই!',
    createdAt: '2026-12-26T10:12:00.000Z',
    flagged: false,
  },
  {
    id: 'ac-2',
    authorName: 'নাহিদ ইসলাম',
    postTitle: 'পদ্মা নদীর মাঝি রিভিউ',
    content: 'হোসেন মিয়া চরিত্রটি নিয়ে আমার সবসময়ই কৌতূহল কাজ করে — সে কি ত্রাণকর্তা নাকি পুঁজিপতির রূপক?',
    createdAt: '2026-12-25T18:05:00.000Z',
    flagged: false,
  },
  {
    id: 'ac-3',
    authorName: 'অজ্ঞাত স্প্যাম প্রোফাইল',
    postTitle: 'রুশ সাহিত্য আলোচনা',
    content: 'ফ্রি পিডিএফ ডাউনলোডের জন্য এই অচেনা লিংকে ক্লিক করুন...',
    createdAt: '2026-12-26T22:40:00.000Z',
    flagged: true,
  },
];

export const DEV_REPORTS = [
  {
    id: 'rep-1',
    targetType: 'comment',
    targetSummary: 'অচেনা পিডিএফ লিংক শেয়ার (রুশ সাহিত্য আলোচনা)',
    reportedBy: 'farhan_notes',
    reason: 'স্প্যাম ও পাইরেটেড লিংক',
    status: 'pending',
    moderatorNote: '',
    createdAt: '2026-12-26T22:50:00.000Z',
  },
  {
    id: 'rep-2',
    targetType: 'post',
    targetSummary: 'অপ্রাসঙ্গিক পণ্যের বিজ্ঞাপন পোস্ট',
    reportedBy: 'anika_sahitya',
    reason: 'অপ্রাসঙ্গিক প্রচারণা',
    status: 'reviewing',
    moderatorNote: 'লেখককে সতর্ক বার্তা দেওয়ার জন্য যাচাই চলছে।',
    createdAt: '2026-12-26T14:20:00.000Z',
  },
  {
    id: 'rep-3',
    targetType: 'member',
    targetSummary: '@kamrul_reader — আলোচনায় ব্যক্তিগত আক্রমণ',
    reportedBy: 'sadia_poetry',
    reason: 'অসদাচরণ ও হয়রানি',
    status: 'resolved',
    moderatorNote: '৭ দিনের সাময়িক সাসপেনশন কার্যকর করা হয়েছে।',
    createdAt: '2026-12-24T19:15:00.000Z',
  },
];

export const DEV_MODERATION_HISTORY = [
  {
    id: 'mod-1',
    action: 'suspend',
    target: '@kamrul_reader',
    actor: 'anika_sahitya',
    reason: 'আলোচনায় ব্যক্তিগত আক্রমণ ও নীতিমালা ভঙ্গ',
    duration: '৭ দিন',
    createdAt: '2026-12-24T20:00:00.000Z',
  },
  {
    id: 'mod-2',
    action: 'remove_content',
    target: 'পোস্ট #post-491',
    actor: 'farhan_notes',
    reason: 'কপিরাইট লঙ্ঘনকারী লিংক',
    duration: 'স্থায়ী',
    createdAt: '2026-12-23T11:15:00.000Z',
  },
  {
    id: 'mod-3',
    action: 'warning',
    target: '@naimur_lit',
    actor: 'rafi_reads',
    reason: 'প্রচারমূলক লিংক পোস্ট করার বিষয়ে প্রথম সতর্কতা',
    duration: 'সতর্কতা',
    createdAt: '2026-12-21T16:40:00.000Z',
  },
];

export const DEV_ADMIN_CATEGORIES = DISCUSSION_CATEGORIES.map((c, idx) => ({
  ...c,
  order: idx + 1,
  active: true,
  postsCount: Math.max(12, 95 - idx * 6),
}));

export const DEV_ANNOUNCEMENTS = [
  {
    id: 'ann-1',
    title: 'ডিসেম্বর মাসিক পাঠ-চ্যালেঞ্জ শুরু হয়েছে!',
    body: 'এই মাসে কমপক্ষে ৪টি বই পড়ুন এবং পাঠশালা CBS-এ আপনার অভিজ্ঞতা ও রিভিউ শেয়ার করুন।',
    pinned: true,
    status: 'published',
    scheduledFor: '2026-12-24',
  },
  {
    id: 'ann-2',
    title: 'Google Drive ব্যক্তিগত স্টোরেজ ইন্টিগ্রেশন নির্দেশিকা',
    body: 'Phase 10 চালু হলে সদস্যরা নিজের Google Drive (`drive.file`) দিয়ে প্রাইভেটভাবে মেসেজিং মিডিয়া শেয়ার করতে পারবেন।',
    pinned: false,
    status: 'scheduled',
    scheduledFor: '2027-01-05',
  },
];

export const DEV_AUDIT_LOGS = [
  {
    id: 'log-1',
    actor: 'rafi_reads',
    role: 'admin',
    action: 'MEMBER_STATUS_UPDATED',
    target: '@kamrul_reader → suspended',
    createdAt: '2026-12-26T21:10:00.000Z',
  },
  {
    id: 'log-2',
    actor: 'anika_sahitya',
    role: 'moderator',
    action: 'ANNOUNCEMENT_PINNED',
    target: 'ডিসেম্বর মাসিক পাঠ-চ্যালেঞ্জ',
    createdAt: '2026-12-25T12:00:00.000Z',
  },
  {
    id: 'log-3',
    actor: 'farhan_notes',
    role: 'content_moderator',
    action: 'REPORT_REVIEWED',
    target: 'rep-2 (reviewing)',
    createdAt: '2026-12-25T09:40:00.000Z',
  },
  {
    id: 'log-4',
    actor: 'rafi_reads',
    role: 'admin',
    action: 'CATEGORY_UPDATED',
    target: 'বই পর্যালোচনা',
    createdAt: '2026-12-22T15:25:00.000Z',
  },
];

export const RBAC_PERMISSIONS = [
  { key: 'manage_roles', bn: 'রোল ও পারমিশন পরিবর্তন', en: 'Manage roles & permissions' },
  { key: 'manage_settings', bn: 'কমিউনিটি ও স্টোরেজ সেটিংস', en: 'Community & storage settings' },
  { key: 'manage_members', bn: 'সদস্য অনুমোদন / ব্যান', en: 'Approve / suspend / ban members' },
  { key: 'moderate_content', bn: 'পোস্ট ও কমেন্ট মডারেশন', en: 'Moderate posts & comments' },
  { key: 'pin_announcements', bn: 'ঘোষণা প্রকাশ ও পিন', en: 'Publish & pin announcements' },
  { key: 'view_audit_logs', bn: 'অডিট লগ দেখা', en: 'View audit logs' },
  { key: 'create_posts', bn: 'পোস্ট ও আলোচনা তৈরি', en: 'Create posts & comments' },
];

export const RBAC_ROLES_MATRIX = [
  {
    role: 'super_admin',
    labelBn: 'সুপার অ্যাডমিন',
    labelEn: 'Super Admin',
    permissions: ['manage_roles', 'manage_settings', 'manage_members', 'moderate_content', 'pin_announcements', 'view_audit_logs', 'create_posts'],
  },
  {
    role: 'admin',
    labelBn: 'অ্যাডমিন',
    labelEn: 'Admin',
    permissions: ['manage_settings', 'manage_members', 'moderate_content', 'pin_announcements', 'view_audit_logs', 'create_posts'],
  },
  {
    role: 'moderator',
    labelBn: 'মডারেটর',
    labelEn: 'Moderator',
    permissions: ['manage_members', 'moderate_content', 'view_audit_logs', 'create_posts'],
  },
  {
    role: 'content_moderator',
    labelBn: 'কন্টেন্ট মডারেটর',
    labelEn: 'Content Moderator',
    permissions: ['moderate_content', 'create_posts'],
  },
  {
    role: 'community_manager',
    labelBn: 'কমিউনিটি ম্যানেজার',
    labelEn: 'Community Manager',
    permissions: ['pin_announcements', 'create_posts'],
  },
  {
    role: 'member',
    labelBn: 'সদস্য',
    labelEn: 'Member',
    permissions: ['create_posts'],
  },
];
