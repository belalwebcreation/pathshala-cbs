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
  Sparkles,
  Trophy,
  User,
  UserCog,
  Users,
  Flag,
  MessageCircle,
} from 'lucide-react';
import { ROUTES } from '@/constants/routes';

export function getMemberNavItems(t, userRole) {
  const isAdmin = ['super_admin','admin','moderator','content_moderator','community_manager'].includes(userRole);
  return [
    { to: ROUTES.FEED, label: t.nav.feed, icon: Home },
    { to: ROUTES.EXPLORE, label: t.nav.explore, icon: Compass },
    { to: ROUTES.BOOK_REVIEWS, label: t.nav.reviews, icon: BookOpen },
    { to: ROUTES.READING_LISTS, label: t.nav.readingLists, icon: Bookmark },
    { to: ROUTES.DISCUSSIONS, label: t.nav.discussions, icon: MessagesSquare },
    { to: ROUTES.CHALLENGES, label: t.nav.challenges, icon: Trophy },
    ...(isAdmin ? [{ to: ROUTES.MEMBERS, label: t.nav.members, icon: Users }] : []),
    { to: ROUTES.MESSAGES, label: t.nav.messages, icon: MessageSquare },
    { to: ROUTES.GROUPS, label: t.nav.groups, icon: Sparkles },
    { to: ROUTES.NOTIFICATIONS, label: t.nav.notifications, icon: Bell },
    { to: ROUTES.PROFILE, label: t.nav.profile, icon: User },
    { to: ROUTES.STORAGE_SETTINGS, label: t.nav.storage, icon: HardDrive },
    { to: ROUTES.SETTINGS, label: t.nav.settings, icon: Settings },
  ];
}

export function getMobileBottomNavItems(t) {
  return [
    { to: ROUTES.FEED, label: t.nav.feed, icon: Home },
    { to: ROUTES.EXPLORE, label: t.nav.explore, icon: Compass },
    { to: ROUTES.MESSAGES, label: t.nav.messages, icon: MessageSquare },
    { to: ROUTES.NOTIFICATIONS, label: t.nav.notifications, icon: Bell },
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
      ],
    },
  ];
}
