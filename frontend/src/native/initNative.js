import { Capacitor } from '@capacitor/core';
import { handleAppAuthUrl } from '@/native/appAuth';

/**
 * Native (Android APK) shell behaviour. No-op on the web.
 * - Hardware back button: go back in history when possible, exit only
 *   from a root screen (login/feed) like a normal Android app.
 * - Status bar themed to the brand colour.
 * - Splash screen hidden once the web app has painted.
 */
export async function initNative() {
  if (!Capacitor.isNativePlatform()) return;

  document.documentElement.classList.add('native-app');

  try {
    const [{ App }, { StatusBar, Style }, { SplashScreen }] = await Promise.all([
      import('@capacitor/app'),
      import('@capacitor/status-bar'),
      import('@capacitor/splash-screen'),
    ]);

    await StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
    await StatusBar.setBackgroundColor({ color: '#243B64' }).catch(() => {});

    // Google sign-in returns from the system browser via deep link.
    App.addListener('appUrlOpen', ({ url }) => { handleAppAuthUrl(url); });
    App.getLaunchUrl().then((launch) => {
      if (launch?.url) handleAppAuthUrl(launch.url);
    }).catch(() => {});

    App.addListener('backButton', ({ canGoBack }) => {
      const path = window.location.pathname;
      const atRoot = path === '/' || path === '/login' || path === '/feed';
      if (canGoBack && !atRoot) {
        window.history.back();
      } else {
        App.exitApp();
      }
    });

    // Hide the splash after first paint so there is no white flash.
    requestAnimationFrame(() => {
      setTimeout(() => SplashScreen.hide().catch(() => {}), 150);
    });
  } catch {
    // Native plugins unavailable (e.g. older WebView): the web app still
    // works normally without the shell extras.
  }
}
