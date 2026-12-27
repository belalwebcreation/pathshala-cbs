# পাঠশালা CBS (Pathshala CBS) — Development Progress & Handoff

**Last Updated:** 2026-12-27  
**Project Root:** `C:\Users\belal\.gemini\antigravity\scratch\pathshala-cbs`  
**Completed:** 13 / 13 Phases  
**Remaining:** 0 / 13 Phases  
**Next Step:** Owner manual setup (Atlas, Google OAuth/Drive, Render + Cloudflare Pages env, seed:rbac) — see README.md checklist

> **2026-12-27 update — Cloudinary feed photos:** News feed post photos now upload to Cloudinary (`POST /api/v1/posts/media`, folder `pathshala-cbs/posts`, max 4 × 10 MB); post delete destroys the Cloudinary assets. Messaging attachments (personal + group) remain on each member's personal Google Drive, unchanged. Set `CLOUDINARY_CLOUD_NAME/API_KEY/API_SECRET` on Render to enable; without them photo upload returns 503 `CLOUDINARY_NOT_CONFIGURED` and text posts still work.

---

## Completed Phases

### ✅ Phase 1 — Frontend Foundation
- Vite 8 + React 19 + Tailwind CSS v4 (`@tailwindcss/vite`) design system
- Brand palette (`#243B64`, `#3563A9`, `#E8A83E`, etc.), Hind Siliguri (bn) + Inter (en), light/dark mode
- Stores (`useUiStore`, `useAuthStore`), Axios `apiClient` (`/api/v1`, `withCredentials: true`), lazy `socketClient`
- Common UI components (`BrandLogo`, `Button`, `Card`, `Badge`, `Avatar`, `ThemeToggle`, `LanguageToggle`, `Skeleton`, `EmptyState`, `ErrorBoundary`)
- 3 layouts: `PublicLayout`, `MemberLayout` (desktop 3-col + mobile bottom nav), `AdminLayout`
- `HomePage`, `PhasePlaceholderPage`, `NotFoundPage`, `AppRouter`

### ✅ Phase 2 — Public Website & Authentication UI
- Zod schemas (`src/schemas/auth.js`), onboarding options (`src/constants/onboarding.js`), reusable `Input`/`Textarea`
- `GoogleSignInButton` & `AuthShell`
- Public pages: `AboutPage`, `GuidelinesPage`, `PrivacyPolicyPage`, `TermsPage`
- Auth pages: `LoginPage` (with forgot password view), `RegisterPage`, `OnboardingPage` (3-step flow with cover/avatar preview, bio counter, interests/genres chips, guidelines acceptance)

### ✅ Phase 3 — Social Feed
- Strictly separated dev sample data (`src/data/devFeedData.js`) + `useFeedStore`
- `ReactionPicker` (7 reactions: Like, Love, Care, Haha, Wow, Sad, Insightful)
- `CommentSection` (comments, 2-level threaded replies, `@mention` highlight, edit/delete/like/report)
- `PostComposer` (post types, 11 categories, visibility, book review metadata, max 4 images preview, Save Draft/Publish)
- `PostCard` (pin badge, read more/less, multi-image grid + lightbox, reaction breakdown/reactors, copy link, share, bookmark, edit/delete/pin/report)
- Pages: `FeedPage` (10 tabs + paginated Load More), `CreatePostPage` (+ Drafts manager), `PostDetailPage`, `SavedPostsPage`
- Route-level `React.lazy()` code splitting in `AppRouter.jsx`
- Verified: `npm run lint` (0 errors/warnings) & `npm run build` (pass, `index` ≈ 315 kB)

### ✅ Phase 4 — Member Features
- Separated dev preview data (`src/data/devMemberData.js`) + `useMemberStore`
- `ProfilePage` (`/profile`, `/members/:username`) with cover/avatar, stats, privacy-respecting display, Follow/Unfollow, Message, Report, Block, and 5 tabs (Posts, Comments, Book Reviews, Reading Lists, About)
- `EditProfilePage` (`/profile/edit`) with React Hook Form + Zod, live image previews (`blob:` cleanup), interests/genres chips, privacy toggles
- `MemberDirectoryPage` (`/members`) with debounced search, interest/genre filters, featured/recent sort, Follow/Unfollow
- `ExplorePage` (`/explore`) global search across posts, members, book reviews, and categories with removable recent search history
- `NotificationsPage` (`/notifications`) with live unread badge in `MemberLayout`, All/Unread filter, Mark read / Mark all read, preferences panel
- `BookReviewsPage` (`/reviews`) with search, genre filter, star rating form; `ReadingListsPage` (`/reading-lists`) with 4 shelves (add/move/remove); `DiscussionsPage` (`/discussions`) with all 11 categories & URL `?category=` sync; `ChallengesPage` (`/challenges`) with join/leave & progress controls
- Wired all 9 routes with `React.lazy()` code splitting in `AppRouter.jsx`

### ✅ Phase 5 — Messaging Frontend & WhatsApp-Style Drive Storage
- Separated dev preview data (`src/data/devMessagingData.js`) + `useMessagingStore` (no raw binaries or permanent public Drive URLs; honest default `connected: false` & `sent` status)
- **Messenger-inspired 3-pane Messaging UI** (`MessagingPage.jsx`, `ConversationSidebar.jsx`, `MessageBubble.jsx`, `ChatInfoDrawer.jsx`):
  - Active Now horizontal avatar strip, rounded search, filter pills (All/Unread/Groups/Archived), unread badges, pin/mute/archive
  - Gradient rounded message bubbles, floating hover toolbar (react/reply/forward/edit/delete), overlapping emoji pills, voice message waveform bar, document & image Drive-private cards, group announcement strip, quick thumbs-up composer, attachment menu, collapsible right Chat Info Drawer (Media/Files/Voice tabs, group members, honest E2EE transparency note)
  - Mobile-first list ↔ chat toggle
- **Groups Management** (`GroupsPage.jsx` at `/groups`): Create new groups with member chip selector, view reading circles, jump to chat
- **WhatsApp-style Personal Google Drive Storage UI** (`StorageSettingsPage.jsx` at `/settings/storage`):
  - Connect / Reconnect / Disconnect preview flow with narrow `drive.file` scope explanation
  - Segmented horizontal storage bar & category breakdown (Videos, Images, Documents, Audio)
  - Auto-sync & fallback preferences (never silently uploads elsewhere), honest Drive quota & reference-tracking deletion notes
- **Settings Navigation** (`SettingsSubNav.jsx`, `AccountSettingsPage.jsx` at `/settings`, `PrivacySettingsPage.jsx` at `/settings/privacy`)
- Wired all 5 Phase 5 routes with `React.lazy()` code splitting in `AppRouter.jsx`

### ✅ Phase 6 — Admin Dashboard Frontend
- Separated dev preview data (`src/data/devAdminData.js`) + `useAdminStore` + reusable `StatCard.jsx`
- Zero placeholder pages left in `AppRouter.jsx` — all 14 Admin routes lazy-loaded & functional in preview mode:
  - `AdminDashboardPage` (KPIs, Recharts daily/weekly/monthly bar charts, pending approvals & open reports queues)
  - `AdminAnalyticsPage` (Recharts area chart for active growth, post-type donut pie chart, aggregate storage delivery health)
  - `AdminMembersPage` (search/filter, approve/suspend/restore, role selector)
  - `AdminPostsPage`, `AdminCommentsPage`, `AdminCategoriesPage` (add/reorder/toggle active), `AdminAnnouncementsPage` (pin/schedule/delete)
  - `AdminReportsPage`, `AdminModerationPage`, `AdminRolesPage` (6-role RBAC matrix), `AdminAuditLogsPage`
  - `AdminMessagingConfigPage` (no private message content exposed), `AdminStorageConfigPage` (no member OAuth tokens exposed), `AdminSettingsPage`

### ✅ Phase 7 — Backend Foundation (`backend/`)
- Express 5 + Mongoose 8 ESM (`"type": "module"`) modular architecture: `config/`, `constants/`, `models/`, `repositories/`, `services/`, `controllers/`, `routes/`, `middlewares/`, `validators/`, `integrations/`, `utils/` (+ placeholders for `integrations/storage`, `sockets`, `jobs`, `templates`)
- Fail-fast Zod-validated env config (`src/config/env.js`) + centralized MongoDB Atlas singleton (`src/config/db.js`) + graceful `SIGINT`/`SIGTERM` shutdown
- Security middlewares: `helmet()`, explicit CORS allowlist with `credentials: true`, rate limiters (global + auth), `express.json({ limit: '1mb' })`, NoSQL `$`-key sanitization, Zod validation middleware, centralized error handler (maps `CastError`, `ValidationError`, `11000`, `ZodError`, JWT errors; hides stack in production)
- Core models: `User` (hidden `email`, `passwordHash`, `googleId`), `UserSession` (hashed refresh tokens + TTL auto-expiry + token family), `Role`, `Permission`
- Auth & Google OAuth 2.0: server-side `google-auth-library` ID token verification, `bcryptjs` password hashing, HTTP-only cookies, JWT access + **refresh token rotation with reuse detection**, `requireAuth`, `requireRoles`, `requirePermission`
- Endpoints live: `/api/health`, `/api/v1/health`, `/api/v1/auth/{google,register,login,refresh,logout,me}`

### ✅ Phase 8 — Social Backend
- 13 new Mongoose models: `Post`, `PostMedia`, `Reaction` (unique `{postId,userId}`), `Comment` (max depth 2), `CommentReaction`, `Follow` (unique `{followerId,followingId}`), `Bookmark` (unique `{userId,postId}`), `BookReview`, `ReadingList`, `ReadingListItem`, `DiscussionCategory`, `CommunityChallenge`, `ChallengeParticipation` (zero binaries stored in MongoDB)
- Strict Zod validators (`src/validators/social.validator.js`) preventing mass assignment
- Services & mounted `/api/v1/*` routes:
  - `/users` (paginated directory, public profile hiding private email, own profile/settings update, toggle follow with atomic counters)
  - `/posts` (paginated feed, CRUD with ownership checks, pin/unpin moderator guard, atomic 7-reaction toggle/change/remove, bookmark toggle, nested comments)
  - `/comments` (edit/delete own or mod, threaded replies capped at depth 2, reaction toggle)
  - `/reviews`, `/reading-lists`, `/categories`, `/challenges`, `/search` (safe regex-escaped public search)

### ✅ Phase 9 — Messaging Backend & Socket.IO
- Installed `socket.io` and created 10 models: `Conversation` (unique deterministic `directKey` for 1:1 chats), `ConversationParticipant`, `Message`, `MessageReaction`, `MessageReceipt`, `MessageAttachment` (metadata only, no binaries/public URLs), `MessageDeletion`, `UserBlock`, `Notification`, `NotificationPreference`
- Authenticated Socket.IO server (`src/sockets/index.js`) verifying JWT from HTTP-only cookie/handshake, enforcing MongoDB room membership before `conversation:join` / typing events, tracking presence, and exporting `emitToConversation`/`emitToUser`
- Services & mounted `/api/v1/*` routes:
  - `/conversations` (list, create 1:1 with block check, detail, flags, paginated messages excluding per-user deletes, send message)
  - `/messages` (edit own text, delete for me/everyone, toggle reaction, mark read + receipt broadcast)
  - `/groups` (create, admin-guarded update/announcement/add/remove, self-leave)
  - `/notifications` (paginated list + unreadCount, mark read/all read, preferences)
  - `/users/:id/block` (toggle block + cleanup follow relations)

### ✅ Phase 10 — Google Drive Media Storage Integration
- Installed `multer` and created 4 models: `ConnectedStorageAccount` (AES-256-GCM encrypted tokens with `select: false`), `StorageFile` (`isPublic: false`, `referenceCount`), `StoragePermission`, `StorageOperationLog`
- AES-256-GCM token cipher (`src/utils/tokenCipher.js`)
- Provider-independent storage abstraction (`src/integrations/storage/`): `StorageProviderInterface`, `GoogleDriveStorageProvider` (Drive v3 API using narrow `drive.file` scope, zero public `anyone` permissions, quota/rate-limit/revoked error mapping), `CloudinaryStorageProvider`, `storageFactory.js`
- Strict Multer MIME allowlist & 25 MB limit (`src/middlewares/upload.middleware.js`)
- Storage service & mounted `/api/v1/storage` routes: `/providers`, `/google/{connect,callback,status,disconnect}`, `/files/upload`, `/files/:id/access`, `DELETE /files/:id` (safe reference-counted delete)

### ✅ Phase 11 — Admin & Moderation Backend
- RBAC verified: 6 roles (`super_admin`, `admin`, `moderator`, `content_moderator`, `community_manager`, `member`) in constants with `ROLE_DEFINITIONS`/`PERMISSION_DEFINITIONS`/`ADMIN_ROLES`; idempotent seed `backend/src/seeds/rbac.seed.js` (`npm run seed:rbac`, upserts Role + Permission docs)
- 5 new models: `Report` (post/comment/user target, reason/status enums, review fields), `Announcement` (bn/en, draft/scheduled/published/archived, pin, schedule/expiry), `CommunitySettings` (singleton `key: default`), `AuditLog` (actor/action/target/metadata/IP — never private message content or secrets), `ModerationAction` (member/post/comment/report action log)
- Strict Zod validators (`src/validators/admin.validator.js`) — allowlisted fields only, no mass assignment; scheduled announcements require `scheduledAt`
- Service (`src/services/admin.service.js`) + routes mounted `/api/v1/admin/*` (all `requireAuth` + per-area `requirePermission`/`requireRoles`):
  - `GET /dashboard` (KPIs + pending approvals/open reports queues), `GET /analytics?days=` (daily member/post/comment growth, by type/category/role/status/report aggregations; messaging = aggregate counts only, no private message content)
  - Members: `GET /members` (search/status/role filters, private email never selected), `POST /members/:id/{approve,suspend,restore,ban}` (guarded status transitions, self/super-admin protection), `PATCH /members/:id/role` (`manage_roles` only)
  - Content: `GET /posts`, `POST /posts/:id/{remove,restore,pin,unpin}`, `GET /comments`, `POST /comments/:id/{remove,restore}` (soft-delete via `deletedAt`)
  - Reports: member creation `POST /api/v1/reports` (target existence + duplicate-open-report guard, no self-report), admin `GET /admin/reports`, `POST /admin/reports/:id/{resolve,dismiss}`
  - Categories: `GET/POST /admin/categories`, `PATCH/DELETE /admin/categories/:id`, `POST /admin/categories/reorder`, `POST /admin/categories/:id/toggle`
  - Announcements: `GET/POST /admin/announcements`, `PATCH/DELETE /admin/announcements/:id`, `POST /admin/announcements/:id/pin` (schedule via status + `scheduledAt`)
  - Settings: `GET/PATCH /admin/settings`; Logs: `GET /admin/audit-logs`, `GET /admin/moderation-actions`
- Every admin mutation writes an `AuditLog` entry; member/content/report moderation also writes a `ModerationAction`
- Verified 2026-12-27: `node --check` pass on all new/changed files; app boots with dummy env (no DB), `/api/health` responds (degraded, DB disconnected), unauthenticated `/admin/*` and `POST /reports` return 401, invalid report/scheduled-announcement payloads rejected by validators, 6 roles confirmed. Live DB-backed flows still need Atlas URI test in Phase 12/13.

---

## Completed Phases (continued)

### ✅ Phase 12 — Full Frontend ↔ Backend Integration
- `frontend/src/services/api.js` + `src/hooks/useApiQueries.js`: TanStack Query hooks/plain functions for auth, feed/posts/comments/reactions/bookmarks, profile/members/follow/block, reviews, reading lists, categories, challenges, search, notifications, conversations/messages/groups, storage, reports, and all admin areas; normalizers map backend `{items,pagination}`/named-key responses to UI shapes
- All stores (`useAuthStore`, `useFeedStore`, `useMemberStore`, `useMessagingStore`, `useAdminStore`) API-backed with empty initial state; **zero production imports of `src/data/dev*.js`** (verified by grep; dev files remain on disk unused); honest loading/empty/error states, no fake data when backend offline
- Auth: session bootstrap `/auth/me`, login/register/logout, refresh-handler, RequireAuth/RequireAdmin guards; Google GIS with `VITE_GOOGLE_CLIENT_ID` posting `{idToken}` to `/auth/google` (disabled with honest note when unset)
- Socket.IO client connects after auth (presence/typing/new message/notifications update cache) with 45s polling fallback; messaging send via API+socket; storage real status/connect/disconnect/quota/upload
- All 14 admin pages on real admin APIs (dashboard/analytics charts, members, posts, comments, reports, moderation, categories, announcements, settings, audit logs, roles read-only matrix)
- `frontend/.env.example` complete; `frontend/public/_redirects` Cloudflare Pages SPA fallback
- Known honest limitations (no backend endpoint): post-media image upload, draft list, password reset, avatar/cover upload, account deletion, message forward — UI states this instead of faking

### ✅ Phase 13 — Testing & Production Readiness
- Backend tests: **46 tests, 44 pass, 0 fail, 2 skipped** (DB integration skipped unless `TEST_MONGO_URI` test DB) — auth/admin/messaging validators, RBAC middleware matrix (6 roles), token service, app security (headers, 401s, CORS, 400s, health)
- Frontend: `npm run lint` 0 errors/warnings; `npm run build` pass (2,652 modules; index 377 kB/gzip 112 kB, charts 421 kB/gzip 107 kB)
- `node --check` pass on all backend src+tests; dummy-env boot health responds degraded without DB by design
- Deployment: root `render.yaml` (backend, healthCheckPath `/api/health`, secrets sync:false), `backend/Procfile`, root `.gitignore`, complete `backend/.env.example` + `frontend/.env.example`
- `README.md` full setup/deploy/env/Google OAuth+Drive/owner checklist

---

### ✅ Messenger Mutual-Follow Gate (2026-12-27)
- Direct (1:1) messaging only when mutual follow (A↔B); groups unaffected. `getOrCreateDirect`/`sendMessage` (private) return 403 `FOLLOW_BACK_REQUIRED`; `listConversations` hides non-mutual private chats (data kept, restored on re-follow)
- Follow-back moment auto-opens the direct conversation with a `system` welcome message, `follow_back` notifications to BOTH members (Chat link `/messages?conversation=<id>`), socket `notification:new` + `conversation:updated`; one-way follow sends a `follow` notification. `toggleFollow` returns `{following, mutual, conversationId?}`
- Profile/directory payloads carry viewer `isFollowing`/`followsMe`/`isMutual` (optionalAuth); UI: Follow / Following / Follow Back / Friends 🤝 states, honest locked Message button, mutual-rule inbox empty states, follow/follow-back notification actions, friendly 403 toasts
- Tests: backend 61 tests, 59 pass, 0 fail, 2 skipped (9 new mutual-follow tests, mock/no-DB); frontend lint 0, build pass

---

## Quick Verification Commands (Windows PowerShell)

```powershell
Set-Location "C:\Users\belal\.gemini\antigravity\scratch\pathshala-cbs\frontend"
npm run lint
npm run build
npm run dev
```

## Notes for Tomorrow
- `src/data/dev*.js` are unused legacy preview data; production paths must not import them.
- Check `recharts@2` deprecation warning when building Phase 6 charts.
- Local `mongod`/`mongosh` are not installed on this PC; plan to use MongoDB Atlas URI in Phase 7.
