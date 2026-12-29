import {
  Activity,
  BarChart3,
  Bell,
  Bookmark,
  BookOpen,
  Compass,
  FolderKanban,
  HardDrive,
  Home,
  LayoutDashboard,
  Megaphone,
  MessageSquare,
  MessagesSquare,
  ScrollText,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Trophy,
  HeartHandshake,
  User,
  UserCog,
  Users,
  Flag,
  MessageCircle,
  BookOpenCheck,
} from 'lucide-react';
import { ROUTES } from '@/constants/routes';

export function getTopNavItems(t) {
  return [
    { to: ROUTES.FEED, label: t.nav.feed, icon: Home },
    { to: ROUTES.EXPLORE, label: t.nav.explore, icon: Compass },
    { to: ROUTES.BOOK_REVIEWS, label: t.nav.reviews, icon: BookOpen },
    { to: ROUTES.READING_LISTS, label: t.nav.readingLists, icon: Bookmark },
  ];
}

// Left sidebar (Facebook-style): profile shortcuts only. Settings lives
// in the avatar menu, so it is intentionally absent here.
export function getMemberNavItems(t, userRole) {
  const isAdmin = ['super_admin','admin','moderator','content_moderator','community_manager'].includes(userRole);
  return [
    { to: ROUTES.DISCUSSIONS, label: t.nav.discussions, icon: MessagesSquare },
    { to: ROUTES.CHALLENGES, label: t.nav.challenges, icon: Trophy },
    // Messenger group chats live inside Messenger (ConversationSidebar /
    // NewGroupModal), so there is no outside "Group Chats" sidebar entry.
    // The /groups route itself stays for deep links.
    // Facebook-style community groups (distinct from Messenger group chats).
    { to: ROUTES.COMMUNITY_GROUPS, label: t.nav.communityGroups, icon: Users },
    { to: ROUTES.SAVED_POSTS, label: t.nav.saved, icon: Bookmark },
    ...(isAdmin ? [{ to: ROUTES.MEMBERS, label: t.nav.members, icon: Users }] : []),
    // Find Reading Partner lives at the bottom of the left sidebar,
    // not in the top center navigation.
    { to: ROUTES.READING_PARTNERS, label: t.nav.readingPartners, icon: HeartHandshake },
  ];
}

export function getMobileBottomNavItems(t) {
  return [
    { to: ROUTES.FEED, label: t.nav.feed, icon: Home },
    { to: ROUTES.EXPLORE, label: t.nav.explore, icon: Compass },
    { to: ROUTES.READING_PARTNERS, label: t.nav.readingPartners, icon: HeartHandshake },
    { to: ROUTES.MESSAGES, label: t.nav.messages, icon: MessageSquare },
    { to: ROUTES.PROFILE, label: t.nav.profile, icon: User },
  ];
}

export function getAdminNavGroups(t) {
  return [
    {
      labelBn: 'সারসংক্ষেপ',
      labelEn: 'Overview',
      items: [
        { to: ROUTES.ADMIN, label: t.adminNav.dashboard, icon: LayoutDashboard, end: true },
        { to: ROUTES.ADMIN_ANALYTICS, label: t.adminNav.analytics, icon: BarChart3 },
      ],
    },
    {
      labelBn: 'কমিউনিটি',
      labelEn: 'Community',
      items: [
        { to: ROUTES.ADMIN_MEMBERS, label: t.adminNav.members, icon: Users },
        { to: ROUTES.ADMIN_POSTS, label: t.adminNav.posts, icon: ScrollText },
        { to: ROUTES.ADMIN_COMMENTS, label: t.adminNav.comments, icon: MessageCircle },
        { to: ROUTES.ADMIN_CATEGORIES, label: t.adminNav.categories, icon: FolderKanban },
        { to: ROUTES.ADMIN_ANNOUNCEMENTS, label: t.adminNav.announcements, icon: Megaphone },
        { to: ROUTES.ADMIN_COMMUNITY_GROUPS, label: t.adminNav.communityGroups || 'Community Groups', icon: Users },
      ],
    },
    {
      labelBn: 'নিরাপত্তা ও মডারেশন',
      labelEn: 'Safety & Moderation',
      items: [
        { to: ROUTES.ADMIN_REPORTS, label: t.adminNav.reports, icon: Flag },
        { to: ROUTES.ADMIN_MODERATION, label: t.adminNav.moderation, icon: ShieldAlert },
        { to: ROUTES.ADMIN_ROLES, label: t.adminNav.roles, icon: UserCog },
        { to: ROUTES.ADMIN_AUDIT_LOGS, label: t.adminNav.auditLogs, icon: Activity },
      ],
    },
    {
      labelBn: 'সিস্টেম কনফিগারেশন',
      labelEn: 'System Config',
      items: [
        { to: ROUTES.ADMIN_MESSAGING, label: t.adminNav.messaging, icon: MessageSquare },
        { to: ROUTES.ADMIN_STORAGE, label: t.adminNav.storage, icon: HardDrive },
        { to: ROUTES.ADMIN_SETTINGS, label: t.adminNav.settings, icon: ShieldCheck },
        { to: ROUTES.ADMIN_CONTENT, label: t.adminNav.content || 'Site Content', icon: BookOpenCheck },
      ],
    },
  ];
}
