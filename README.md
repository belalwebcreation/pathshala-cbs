# পাঠশালা CBS (Pathshala CBS)

**A Community of Readers, Thinkers & Literature Lovers.**

Independent, production-oriented MERN-stack social platform for a Bangla-first
reading community: social feed, book reviews, reading lists, literature
discussion, real-time messaging, personal Google Drive media storage, and a
role-based admin/moderation dashboard.

> Status: Phases 1–11 complete (frontend UI, backend API, Socket.IO messaging,
> Drive storage, admin/RBAC). Phase 13 (tests, deployment config, docs) is in
> this repo. Phase 12 (full frontend ↔ backend integration) is the remaining
> wiring work — see `PROGRESS.md`.

## Architecture

```text
Browser (React 19 + Vite + Tailwind v4, Bangla-first, light/dark)
   │  HTTPS, httpOnly cookies (access JWT) + refresh-token rotation
   ▼
Cloudflare Pages  ── static frontend (frontend/dist)
   │  REST /api/v1  +  Socket.IO (authenticated, room-membership checked)
   ▼
Render Web Service ── Express 5 API (backend/, rootDir)
   │  Mongoose 8
   ▼
MongoDB Atlas ── users, posts, messages (metadata only), reports, audit logs…
Google APIs ──── ID-token sign-in verification + per-member Drive storage
                 (narrow drive.file scope; media binaries live in each
                  member's own Drive, never in MongoDB, never public)
```

**Backend layout** (`backend/src/`): `config/` (fail-fast Zod env, DB),
`constants/` (6 roles + permissions), `models/`, `repositories/`, `services/`,
`controllers/`, `routes/` (all under `/api/v1`), `middlewares/` (auth, RBAC,
rate limit, NoSQL-injection guard, Zod validation, upload allowlist, error
handler), `validators/`, `integrations/` (Google auth, Drive/Cloudinary
storage providers), `sockets/`, `seeds/`, `utils/` (AES-256-GCM token cipher).

**Security defaults:** Helmet headers, explicit CORS origin allowlist with
credentials (never `*`), global + auth rate limiters, 1 MB JSON limit,
`$`-key/dotted-key rejection, bcrypt password hashing, httpOnly cookies,
short-lived access JWT (15 min) + rotating refresh tokens with reuse
detection (hashed at rest, TTL expiry), Drive OAuth tokens AES-256-GCM
encrypted at rest, strict Zod validators (unknown fields stripped — no mass
assignment), centralized error handler (stack hidden in production).

**Roles (RBAC, 6):** `super_admin` (all permissions incl. `manage_roles`),
`admin`, `moderator`, `content_moderator`, `community_manager`, `member`.
Permissions: `manage_roles`, `manage_settings`, `manage_members`,
`moderate_content`, `pin_announcements`, `view_audit_logs`, `create_posts`.

**API surface** (`/api/v1`): `health`, `auth` (google/register/login/refresh/
logout/me), `users`, `posts`, `comments`, `reviews`, `reading-lists`,
`categories`, `challenges`, `search`, `conversations`, `messages`, `groups`,
`notifications`, `storage` (providers, google connect/callback/status/
disconnect, files upload/access/delete), `reports`, `admin/*` (dashboard,
analytics, members, posts, comments, reports, categories, announcements,
settings, audit-logs, moderation-actions). Unversioned `GET /api/health` is
the deployment health check: `200` when MongoDB is connected, `503`
`degraded` otherwise.

## Local setup

Prerequisites: Node.js ≥ 20, a MongoDB Atlas cluster (or local MongoDB),
optionally a Google Cloud OAuth client (below).

### Backend

```bash
cd backend
cp .env.example .env     # PowerShell: Copy-Item .env.example .env
# edit .env — at minimum MONGO_URI + two 32+ char JWT secrets
npm install
npm run seed:rbac        # idempotent: upserts 6 roles + permissions
npm run dev              # http://localhost:5000  (node --watch)
```

Verify: `curl http://localhost:5000/api/health` → `{"status":"ok",...}`.

> The server is fail-fast: invalid env or an unreachable MongoDB exits the
> process with a clear log line instead of serving a broken API.

### Frontend

```bash
cd frontend
cp .env.example .env     # PowerShell: Copy-Item .env.example .env
npm install
npm run dev              # http://localhost:5173
```

In dev, Vite proxies `/api` and `/socket.io` to `http://localhost:5000`
(`frontend/vite.config.js`), so cookies stay same-site and
`COOKIE_SAME_SITE=lax` works locally.

## Environment variables

### Backend (`backend/.env`, template: `backend/.env.example`)

| Variable | Required | Default / notes |
|---|---|---|
| `NODE_ENV` | no | `development` (`production`/`test`); production enables Secure cookies |
| `PORT` | no | `5000`; Render injects its own — don't set it there |
| `MONGO_URI` | **yes** | Atlas connection string incl. database name |
| `CLIENT_URLS` | prod | Comma-separated exact frontend origins for CORS, e.g. `https://pathshala-cbs.pages.dev` |
| `JWT_ACCESS_SECRET` | **yes** | ≥ 32 chars, random, unique |
| `JWT_REFRESH_SECRET` | **yes** | ≥ 32 chars, random, different from access secret |
| `JWT_ACCESS_EXPIRES_IN` | no | `15m` |
| `JWT_REFRESH_EXPIRES_DAYS` | no | `30` (1–90) |
| `COOKIE_DOMAIN` | no | Empty unless API+frontend share a parent domain |
| `COOKIE_SAME_SITE` | prod | `lax` local; **`none`** when frontend (Pages) and API (Render) are cross-site |
| `GOOGLE_CLIENT_ID` | for Google | OAuth 2.0 Web client ID (sign-in audience + Drive) |
| `GOOGLE_CLIENT_SECRET` | for Drive | Server-only, never in frontend |
| `GOOGLE_REDIRECT_URI` | for Drive | Must match Google Console exactly, e.g. `https://<api>.onrender.com/api/v1/storage/google/callback` |
| `TOKEN_ENCRYPTION_KEY` | for Drive | Exactly 64 hex chars (32 bytes); changing it orphans stored Drive tokens |
| `CLOUDINARY_CLOUD_NAME` / `CLOUDINARY_API_KEY` / `CLOUDINARY_API_SECRET` | for feed photos | **News feed post photos only** (folder `pathshala-cbs/posts`, max 4 × 10 MB via `POST /api/v1/posts/media`). Messaging attachments stay on each member's personal Google Drive. Without these, photo upload returns 503 and text posts still work |

Generate secrets:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"  # JWT secrets
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"  # TOKEN_ENCRYPTION_KEY
```

### Frontend (`frontend/.env`, template: `frontend/.env.example`)

| Variable | Local | Production (Cloudflare Pages) |
|---|---|---|
| `VITE_API_BASE_URL` | `/api/v1` (Vite proxy) | `https://<api>.onrender.com/api/v1` |
| `VITE_SOCKET_URL` | `http://localhost:5000` | `https://<api>.onrender.com` |
| `VITE_GOOGLE_CLIENT_ID` | same ID as backend `GOOGLE_CLIENT_ID` | same |
| `VITE_APP_NAME` / `VITE_APP_NAME_EN` / `VITE_DEFAULT_LANG` | `পাঠশালা CBS` / `Pathshala CBS` / `bn` | same |

Never put secrets in `VITE_*` variables — they are shipped to the browser.

## Google OAuth + Drive setup (one-time, manual)

One Google Cloud **OAuth 2.0 Web application** client serves both sign-in and
Drive storage:

1. [Google Cloud Console](https://console.cloud.google.com/) → create/select
   a project → **APIs & Services → Library**: enable **Google Drive API**.
2. **OAuth consent screen**: External, app name/logo/support email, add scopes
   `openid`, `email`, and `https://www.googleapis.com/auth/drive.file`
   (narrow: app-created files only). While in *Testing*, only listed test
   users can connect; publish the app for general members (Google may require
   verification for Drive scopes — start this early).
3. **Credentials → Create OAuth client ID → Web application**:
   - Authorized JavaScript origins: `http://localhost:5173` and
     `https://<your-site>.pages.dev` (+ custom domain if any).
   - Authorized redirect URIs:
     `http://localhost:5000/api/v1/storage/google/callback` and
     `https://<your-api>.onrender.com/api/v1/storage/google/callback`.
4. Copy the client ID to backend `GOOGLE_CLIENT_ID` **and** frontend
   `VITE_GOOGLE_CLIENT_ID`; client secret only to backend
   `GOOGLE_CLIENT_SECRET`. Set backend `GOOGLE_REDIRECT_URI` to the exact
   redirect URI for that environment and a 64-hex `TOKEN_ENCRYPTION_KEY`.
5. Test: sign in with Google, then Settings → Storage → Connect Drive,
   upload a file, confirm it appears in that member's Drive and is **not**
   publicly shared.

## Deployment

### Backend → Render

`render.yaml` at the repo root is a Render Blueprint (web service,
`rootDir: backend`, build `npm install`, start `npm start`,
`healthCheckPath: /api/health`, secrets as `sync: false` prompts).

1. Push the repo to GitHub. In Render: **New → Blueprint**, connect the repo.
2. Fill the prompted secrets: `MONGO_URI`, `CLIENT_URLS` (the Pages origin),
   `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, `GOOGLE_*`,
   `TOKEN_ENCRYPTION_KEY`. `NODE_ENV=production` and
   `COOKIE_SAME_SITE=none` are preset in the blueprint.
3. MongoDB Atlas → **Network Access**: allow Render to connect
   (`0.0.0.0/0` on free tier, since Render free IPs aren't static — rely on
   strong DB credentials; tighten if you move to a paid plan with static IPs).
4. After first deploy, run the RBAC seed once against production
   (Render Shell, or locally with production `MONGO_URI` in a temporary env):
   `npm run seed:rbac` from `backend/`.
5. Verify `https://<api>.onrender.com/api/health` returns `200 {"status":"ok"}`.
   Note: Render free services sleep when idle — first request after sleep is
   slow, and Socket.IO reconnects on wake.

### Frontend → Cloudflare Pages

1. Cloudflare dashboard → **Workers & Pages → Create → Pages → Connect to Git**.
2. Build settings: root directory `frontend`, build command `npm run build`,
   output directory `dist`.
3. Environment variables (Production): `VITE_API_BASE_URL`,
   `VITE_SOCKET_URL`, `VITE_GOOGLE_CLIENT_ID` as in the table above.
4. Deploy, then set backend `CLIENT_URLS` on Render to the exact Pages origin
   (and redeploy/restart the API), and add that origin to Google Console
   JavaScript origins.
5. Refresh a deep link (e.g. `/feed`) on the deployed site; if it 404s, add
   an SPA fallback (`frontend/public/_redirects` with `/* /index.html 200`).

## Tests

```bash
cd backend
npm test
```

Built-in `node:test` only — no extra test dependencies, no real DB or secrets.
Unit/smoke coverage: auth/admin/messaging validators, RBAC middleware
allow/deny matrix, token service + AES-256-GCM cipher, app boot on an
ephemeral port (health, security headers, CORS, 401 on protected routes,
validation 400s, NoSQL-injection guard, 404).

DB-backed integration tests live in `backend/tests/db.integration.test.js` and
are **skipped** unless you opt in with a throwaway database whose name
contains `test`:

```bash
TEST_MONGO_URI=mongodb://127.0.0.1:27017/pathshala-test npm test
```

## Manual steps checklist (owner)

- [ ] MongoDB Atlas: cluster + DB user + Network Access for Render; copy `MONGO_URI`
- [ ] Generate JWT secrets + `TOKEN_ENCRYPTION_KEY`; store them only in Render env / local `.env`
- [ ] Google Cloud: Drive API enabled, consent screen (+ publish/verification), OAuth client with both origins + both redirect URIs
- [ ] Render: create service from `render.yaml`, fill secret env vars, confirm `/api/health` is `200`
- [ ] Run `npm run seed:rbac` once against production DB
- [ ] Create the first account, then promote it to `super_admin` directly in Atlas (`users.role`) — there is intentionally no public self-promotion
- [ ] Cloudflare Pages: connect repo, build settings, `VITE_*` env vars
- [ ] Set Render `CLIENT_URLS` to the real Pages origin; verify login cookies work cross-site (`COOKIE_SAME_SITE=none`)
- [ ] Verify deep-link refresh on Pages (SPA fallback if needed)
- [ ] End-to-end smoke: register/login, Google sign-in, post, message (two accounts), report → admin resolve, Drive connect + upload
- [ ] Phase 12: replace frontend `src/data/dev*.js` preview stores with live API calls before public launch

## Project structure

```text
pathshala-cbs/
├── render.yaml        # Render Blueprint (backend API)
├── PROGRESS.md        # Phase-by-phase handoff notes
├── frontend/          # React + Vite + Tailwind v4 (Phases 1–6 UI)
└── backend/           # Express 5 + Mongoose 8 + Socket.IO (Phases 7–11, 13)
    ├── Procfile       # web: npm start (non-Render hosts)
    ├── .env.example
    ├── src/
    └── tests/         # node:test unit/smoke + opt-in DB integration
```
