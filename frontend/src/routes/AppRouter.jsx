import { Suspense, lazy, useEffect, useRef } from 'react';
import { BrowserRouter, Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { PublicLayout } from '@/layouts/PublicLayout';
import { MemberLayout } from '@/layouts/MemberLayout';
import { AdminLayout } from '@/layouts/AdminLayout';
import { PageLoader } from '@/components/common/Skeleton';
import { NotFoundPage } from '@/pages/common/NotFoundPage';
import { ROUTES } from '@/constants/routes';
import { ADMIN_ROLES } from '@/constants';
import { useAuthStore } from '@/store/useAuthStore';
import { hasPendingAppAuth, maybeRedirectToApp } from '@/native/appAuth';

/** Member routes require a cookie session (checked on app load). */
function RequireAuth() {
  const user = useAuthStore((s) => s.user);
  const isCheckingAuth = useAuthStore((s) => s.isCheckingAuth);
  const location = useLocation();
  if (isCheckingAuth) return <PageLoader />;
  if (!user) {
    return <Navigate to={ROUTES.LOGIN} replace state={{ from: location.pathname }} />;
  }
  return <Outlet />;
}

/** Admin routes additionally require an admin-capable role. */
function RequireAdmin() {
  const user = useAuthStore((s) => s.user);
  const isCheckingAuth = useAuthStore((s) => s.isCheckingAuth);
  const location = useLocation();
  if (isCheckingAuth) return <PageLoader />;
  if (!user) {
    return <Navigate to={ROUTES.LOGIN} replace state={{ from: location.pathname }} />;
  }
  if (!ADMIN_ROLES.includes(user.role)) {
    return <Navigate to={ROUTES.FEED} replace />;
  }
  return <Outlet />;
}

function GuestOnly() {
  const user = useAuthStore((s) => s.user);
  const isCheckingAuth = useAuthStore((s) => s.isCheckingAuth);
  const appHandoffRef = useRef(false);
  useEffect(() => {
    // App opened the login page but the browser was already signed in:
    // mint the handoff code immediately instead of showing the feed.
    if (user && !appHandoffRef.current && hasPendingAppAuth()) {
      appHandoffRef.current = true;
      maybeRedirectToApp();
    }
  }, [user]);
  if (isCheckingAuth) return <PageLoader />;
  if (user) return <Navigate to={user.onboardingCompleted ? ROUTES.FEED : ROUTES.ONBOARDING} replace />;
  return <Outlet />;
}

/** Site entry: straight to login for guests, feed for members. */
function EntryRedirect() {
  const user = useAuthStore((s) => s.user);
  const isCheckingAuth = useAuthStore((s) => s.isCheckingAuth);
  if (isCheckingAuth) return <PageLoader />;
  if (user) return <Navigate to={user.onboardingCompleted ? ROUTES.FEED : ROUTES.ONBOARDING} replace />;
  return <Navigate to={ROUTES.LOGIN} replace />;
}

const GuidelinesPage = lazy(() =>
  import('@/pages/public/GuidelinesPage').then((m) => ({ default: m.GuidelinesPage }))
);
const PrivacyPolicyPage = lazy(() =>
  import('@/pages/public/PrivacyPolicyPage').then((m) => ({ default: m.PrivacyPolicyPage }))
);
const TermsPage = lazy(() =>
  import('@/pages/public/TermsPage').then((m) => ({ default: m.TermsPage }))
);
const DownloadAppPage = lazy(() =>
  import('@/pages/public/DownloadAppPage').then((m) => ({ default: m.DownloadAppPage }))
);
const LoginPage = lazy(() =>
  import('@/pages/auth/LoginPage').then((m) => ({ default: m.LoginPage }))
);
const RegisterPage = lazy(() =>
  import('@/pages/auth/RegisterPage').then((m) => ({ default: m.RegisterPage }))
);
const FacebookCallbackPage = lazy(() =>
  import('@/pages/auth/FacebookCallbackPage').then((m) => ({ default: m.FacebookCallbackPage }))
);
const ResetPasswordPage = lazy(() =>
  import('@/pages/auth/ResetPasswordPage').then((m) => ({ default: m.ResetPasswordPage }))
);
const OnboardingPage = lazy(() =>
  import('@/pages/auth/OnboardingPage').then((m) => ({ default: m.OnboardingPage }))
);
const FeedPage = lazy(() =>
  import('@/pages/member/FeedPage').then((m) => ({ default: m.FeedPage }))
);
const CreatePostPage = lazy(() =>
  import('@/pages/member/CreatePostPage').then((m) => ({ default: m.CreatePostPage }))
);
const PostDetailPage = lazy(() =>
  import('@/pages/member/PostDetailPage').then((m) => ({ default: m.PostDetailPage }))
);
const SavedPostsPage = lazy(() =>
  import('@/pages/member/SavedPostsPage').then((m) => ({ default: m.SavedPostsPage }))
);
const ProfilePage = lazy(() =>
  import('@/pages/member/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const EditProfilePage = lazy(() =>
  import('@/pages/member/EditProfilePage').then((m) => ({ default: m.EditProfilePage }))
);
const MemberDirectoryPage = lazy(() =>
  import('@/pages/member/MemberDirectoryPage').then((m) => ({ default: m.MemberDirectoryPage }))
);
const ExplorePage = lazy(() =>
  import('@/pages/member/ExplorePage').then((m) => ({ default: m.ExplorePage }))
);
const NotificationsPage = lazy(() =>
  import('@/pages/member/NotificationsPage').then((m) => ({ default: m.NotificationsPage }))
);
const BookReviewsPage = lazy(() =>
  import('@/pages/member/BookReviewsPage').then((m) => ({ default: m.BookReviewsPage }))
);
const ReadingListsPage = lazy(() =>
  import('@/pages/member/ReadingListsPage').then((m) => ({ default: m.ReadingListsPage }))
);
const DiscussionsPage = lazy(() =>
  import('@/pages/member/DiscussionsPage').then((m) => ({ default: m.DiscussionsPage }))
);
const ChallengesPage = lazy(() =>
  import('@/pages/member/ChallengesPage').then((m) => ({ default: m.ChallengesPage }))
);
const ReadingPartnersPage = lazy(() =>
  import('@/pages/member/ReadingPartnersPage').then((m) => ({ default: m.ReadingPartnersPage }))
);
const CommunityGroupsPage = lazy(() =>
  import('@/pages/member/CommunityGroupsPage').then((m) => ({ default: m.CommunityGroupsPage }))
);
const CommunityGroupDetailPage = lazy(() =>
  import('@/pages/member/CommunityGroupDetailPage').then((m) => ({
    default: m.CommunityGroupDetailPage,
  }))
);
const MessagingPage = lazy(() =>
  import('@/pages/messaging/MessagingPage').then((m) => ({ default: m.MessagingPage }))
);
const GroupsPage = lazy(() =>
  import('@/pages/messaging/GroupsPage').then((m) => ({ default: m.GroupsPage }))
);
const StorageSettingsPage = lazy(() =>
  import('@/pages/messaging/StorageSettingsPage').then((m) => ({ default: m.StorageSettingsPage }))
);
const AccountSettingsPage = lazy(() =>
  import('@/pages/messaging/AccountSettingsPage').then((m) => ({ default: m.AccountSettingsPage }))
);
const PrivacySettingsPage = lazy(() =>
  import('@/pages/messaging/PrivacySettingsPage').then((m) => ({ default: m.PrivacySettingsPage }))
);
const AdminDashboardPage = lazy(() =>
  import('@/pages/admin/AdminDashboardPage').then((m) => ({ default: m.AdminDashboardPage }))
);
const AdminAnalyticsPage = lazy(() =>
  import('@/pages/admin/AdminAnalyticsPage').then((m) => ({ default: m.AdminAnalyticsPage }))
);
const AdminMembersPage = lazy(() =>
  import('@/pages/admin/AdminMembersPage').then((m) => ({ default: m.AdminMembersPage }))
);
const AdminPostsPage = lazy(() =>
  import('@/pages/admin/AdminPostsPage').then((m) => ({ default: m.AdminPostsPage }))
);
const AdminCommentsPage = lazy(() =>
  import('@/pages/admin/AdminCommentsPage').then((m) => ({ default: m.AdminCommentsPage }))
);
const AdminReportsPage = lazy(() =>
  import('@/pages/admin/AdminReportsPage').then((m) => ({ default: m.AdminReportsPage }))
);
const AdminModerationPage = lazy(() =>
  import('@/pages/admin/AdminModerationPage').then((m) => ({ default: m.AdminModerationPage }))
);
const AdminCategoriesPage = lazy(() =>
  import('@/pages/admin/AdminCategoriesPage').then((m) => ({ default: m.AdminCategoriesPage }))
);
const AdminAnnouncementsPage = lazy(() =>
  import('@/pages/admin/AdminAnnouncementsPage').then((m) => ({ default: m.AdminAnnouncementsPage }))
);
const AdminMessagingConfigPage = lazy(() =>
  import('@/pages/admin/AdminMessagingConfigPage').then((m) => ({ default: m.AdminMessagingConfigPage }))
);
const AdminStorageConfigPage = lazy(() =>
  import('@/pages/admin/AdminStorageConfigPage').then((m) => ({ default: m.AdminStorageConfigPage }))
);
const AdminRolesPage = lazy(() =>
  import('@/pages/admin/AdminRolesPage').then((m) => ({ default: m.AdminRolesPage }))
);
const AdminAuditLogsPage = lazy(() =>
  import('@/pages/admin/AdminAuditLogsPage').then((m) => ({ default: m.AdminAuditLogsPage }))
);
const AdminContentPage = lazy(() =>
  import('@/pages/admin/AdminContentPage').then((m) => ({ default: m.AdminContentPage }))
);
const AdminCommunityGroupsPage = lazy(() =>
  import('@/pages/admin/AdminCommunityGroupsPage').then((m) => ({
    default: m.AdminCommunityGroupsPage,
  }))
);
const AdminSettingsPage = lazy(() =>
  import('@/pages/admin/AdminSettingsPage').then((m) => ({ default: m.AdminSettingsPage }))
);

export function AppRouter() {
  return (
    <BrowserRouter>
      <Suspense fallback={<PageLoader />}>
        <Routes>
        {/* 1. Public & Auth Routes */}
        <Route element={<PublicLayout />}>
          <Route path={ROUTES.HOME} element={<EntryRedirect />} />
          <Route path={ROUTES.ABOUT} element={<EntryRedirect />} />
          <Route path={ROUTES.GUIDELINES} element={<GuidelinesPage />} />
          <Route path={ROUTES.PRIVACY} element={<PrivacyPolicyPage />} />
          <Route path={ROUTES.TERMS} element={<TermsPage />} />
          <Route path={ROUTES.DOWNLOAD} element={<DownloadAppPage />} />
          <Route element={<GuestOnly />}>
            <Route path={ROUTES.LOGIN} element={<LoginPage />} />
            <Route path={ROUTES.REGISTER} element={<RegisterPage />} />
          </Route>
          <Route path={ROUTES.FACEBOOK_CALLBACK} element={<FacebookCallbackPage />} />
          <Route path={ROUTES.RESET_PASSWORD} element={<ResetPasswordPage />} />
          <Route element={<RequireAuth />}>
            <Route path={ROUTES.ONBOARDING} element={<OnboardingPage />} />
          </Route>
        </Route>

        {/* 2. Member & Messaging Routes */}
        <Route element={<RequireAuth />}>
        <Route element={<MemberLayout />}>
          <Route path={ROUTES.FEED} element={<FeedPage />} />
          <Route path={ROUTES.EXPLORE} element={<ExplorePage />} />
          <Route path={ROUTES.CREATE_POST} element={<CreatePostPage />} />
          <Route path={ROUTES.POST_DETAIL} element={<PostDetailPage />} />
          <Route path={ROUTES.BOOK_REVIEWS} element={<BookReviewsPage />} />
          <Route path={ROUTES.READING_LISTS} element={<ReadingListsPage />} />
          <Route path={ROUTES.DISCUSSIONS} element={<DiscussionsPage />} />
          <Route path={ROUTES.CHALLENGES} element={<ChallengesPage />} />
          <Route path={ROUTES.READING_PARTNERS} element={<ReadingPartnersPage />} />
          <Route path={ROUTES.COMMUNITY_GROUPS} element={<CommunityGroupsPage />} />
          <Route path={ROUTES.COMMUNITY_GROUP_DETAIL} element={<CommunityGroupDetailPage />} />
          <Route element={<RequireAdmin />}><Route path={ROUTES.MEMBERS} element={<MemberDirectoryPage />} /></Route>
          <Route path={ROUTES.PROFILE} element={<ProfilePage />} />
          <Route path={ROUTES.MEMBER_PROFILE} element={<ProfilePage />} />
          <Route path={ROUTES.EDIT_PROFILE} element={<EditProfilePage />} />
          <Route path={ROUTES.SAVED_POSTS} element={<SavedPostsPage />} />
          <Route path={ROUTES.NOTIFICATIONS} element={<NotificationsPage />} />
          <Route path={ROUTES.MESSAGES} element={<MessagingPage />} />
          <Route path={ROUTES.GROUPS} element={<GroupsPage />} />
          <Route path={ROUTES.SETTINGS} element={<AccountSettingsPage />} />
          <Route path={ROUTES.STORAGE_SETTINGS} element={<StorageSettingsPage />} />
          <Route path={ROUTES.PRIVACY_SETTINGS} element={<PrivacySettingsPage />} />
        </Route>

        </Route>

        {/* 3. Admin Dashboard Routes */}
        <Route element={<RequireAdmin />}>
        <Route element={<AdminLayout />}>
          <Route path={ROUTES.ADMIN} element={<AdminDashboardPage />} />
          <Route path={ROUTES.ADMIN_ANALYTICS} element={<AdminAnalyticsPage />} />
          <Route path={ROUTES.ADMIN_MEMBERS} element={<AdminMembersPage />} />
          <Route path={ROUTES.ADMIN_POSTS} element={<AdminPostsPage />} />
          <Route path={ROUTES.ADMIN_COMMENTS} element={<AdminCommentsPage />} />
          <Route path={ROUTES.ADMIN_REPORTS} element={<AdminReportsPage />} />
          <Route path={ROUTES.ADMIN_MODERATION} element={<AdminModerationPage />} />
          <Route path={ROUTES.ADMIN_CATEGORIES} element={<AdminCategoriesPage />} />
          <Route path={ROUTES.ADMIN_ANNOUNCEMENTS} element={<AdminAnnouncementsPage />} />
          <Route path={ROUTES.ADMIN_MESSAGING} element={<AdminMessagingConfigPage />} />
          <Route path={ROUTES.ADMIN_STORAGE} element={<AdminStorageConfigPage />} />
          <Route path={ROUTES.ADMIN_ROLES} element={<AdminRolesPage />} />
          <Route path={ROUTES.ADMIN_AUDIT_LOGS} element={<AdminAuditLogsPage />} />
          <Route path={ROUTES.ADMIN_SETTINGS} element={<AdminSettingsPage />} />
          <Route path={ROUTES.ADMIN_CONTENT} element={<AdminContentPage />} />
          <Route path={ROUTES.ADMIN_COMMUNITY_GROUPS} element={<AdminCommunityGroupsPage />} />
        </Route>
        </Route>

        {/* Fallback 404 */}
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      </Suspense>
    </BrowserRouter>
  );
}
