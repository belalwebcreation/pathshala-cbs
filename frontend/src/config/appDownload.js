import { Capacitor } from '@capacitor/core';

/**
 * Official Android app download — single source of truth for the website.
 * The APK is hosted on this same domain under /download/ (see
 * public/download/latest.json, kept in sync with these values).
 * On every new release: replace the APK file, bump version/size/sha256
 * here and in latest.json.
 */
export const APP_DOWNLOAD = {
  version: '1.1',
  fileName: 'Pathshala-CBS-v1.1.apk',
  url: '/download/Pathshala-CBS-v1.1.apk',
  sizeMB: '3.0',
  minAndroid: '6.0',
  releasedAt: '2026-12-30',
  sha256: 'cc9be506f0fd6cd0de6b2b11f4f8f42113f17fd7497f5a4f0fadc7b9def8d45e',
  developer: {
    name: 'Belal Hossain',
    brand: 'BelalWebCreation',
    url: 'https://belalwebcreation.pages.dev/',
  },
};

/** True when already running inside the Android app — never offer the APK there. */
export function isNativeApp() {
  return Capacitor.isNativePlatform();
}

/** True for Android phones/tablets browsing the website. */
export function isAndroidDevice() {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent || '');
}
