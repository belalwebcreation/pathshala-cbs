# পাঠশালা CBS — Android APK (Capacitor)

One universal signed APK (no ABI/density splits) that installs on
Android 6.0 (API 23) and newer phones. The web app is bundled inside the
APK; only API/socket/media traffic uses the network, so screens open
fast and smooth even on low-end phones.

- Package: `com.belalwebcreation.pathshalacbs`
- Capacitor 7 (chosen over newer majors because they raise the minimum
  Android version; 7 keeps Android 6+ support)
- `capacitor.config.json` serves the bundle under the production
  hostname `pathshala-cbs.pages.dev` (assets are still local). This
  keeps the existing backend CORS allowlist, the Google sign-in
  authorized origin, and the registered Facebook OAuth redirect URI
  working inside the app with no server change.
- Native extras (`src/native/initNative.js`): hardware back button,
  themed status bar, splash screen. No-op on the web.

## Build a new APK

```bash
cd frontend
VITE_API_BASE_URL=https://pathshala-cbs-api.onrender.com/api/v1 \
VITE_SOCKET_URL=https://pathshala-cbs-api.onrender.com \
VITE_GOOGLE_CLIENT_ID=<web client id> \
VITE_FACEBOOK_APP_ID=<facebook app id> \
npm run build
npx cap sync android
cd android && ./gradlew assembleRelease
# APK: android/app/build/outputs/apk/release/app-release.apk
```

Bump `versionCode`/`versionName` in `android/app/build.gradle` for
every release.

## Signing (important)

Release signing reads `android/keystore.properties` (gitignored).
The keystore itself must never be committed or shared. Every future
update must be signed with the same keystore, otherwise phones and
the Play Store reject it as a different app. Keep a private backup
of the keystore file and its password.

For the Play Store, build an AAB instead: `./gradlew bundleRelease`
(developer account is a one-time USD 25).

## Website download (official hosting)

The signed APK is hosted on the website itself so members can download
it from the login page, the Android smart banner, or the shareable
page https://pathshala-cbs.pages.dev/download

- File: `public/download/Pathshala-CBS-v<version>.apk`
  (Cloudflare Pages serves it; `public/_headers` sets the APK
  content type + attachment disposition)
- Manifest: `public/download/latest.json` (version, size, SHA-256,
  developer credit) — keep in sync with `src/config/appDownload.js`,
  which drives the download card, banner and /download page.
- Designed & developed by **Belal Hossain (BelalWebCreation)** —
  credit is shown on the download card, /download page and footer.

New release checklist: build + sign APK → replace the file in
`public/download/` → update version/size/SHA-256 in `latest.json`
and `src/config/appDownload.js` → deploy the website.

Note: `npm run cap:sync` deletes `dist/download` before syncing so
the hosted APK is never bundled inside the next APK.

## Google sign-in in the app (v1.1+)

Google blocks OAuth inside embedded WebViews, so the GIS button cannot
work in the APK (it appears stuck). Instead the app opens the website
login in the phone's real browser (`@capacitor/browser`, with a fallback
through `GET /api/v1/auth/app-login` for older shells), the member signs
in with Google there, and the website deep-links a one-time,
PKCE-bound code back to `com.belalwebcreation.pathshalacbs://auth`,
which the app exchanges for a session (`POST /auth/app-code/exchange`).
The verifier never leaves the phone, so an intercepted deep link is
useless. Email/Facebook sign-in inside the app is unchanged.
