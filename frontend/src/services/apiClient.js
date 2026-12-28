import axios from 'axios';
import { env } from '@/config/env';

/**
 * Shared Axios instance.
 * Uses relative `/api/v1` in development (proxied by Vite) so HTTP-only
 * cookies work cleanly without hardcoding backend origins.
 */
/**
 * Token fallback for cross-site deployments (pages.dev -> onrender.com):
 * mobile Chrome may block/drop the third-party auth cookies, so the login
 * response also returns tokens sent as a Bearer header. Cookies remain
 * the primary path where allowed.
 *
 * XSS hardening: the short-lived access token is MEMORY-ONLY (never
 * localStorage); on reload the first 401 transparently refreshes it from
 * the refresh token. The refresh token stays in localStorage because the
 * cross-site cookie cannot be relied on on mobile — that is the accepted
 * tradeoff until frontend/API share a custom domain (first-party
 * httpOnly cookies), at which point both can leave localStorage.
 */
const ACCESS_KEY = 'pcbs_access_token';
const REFRESH_KEY = 'pcbs_refresh_token';
const SESSION_HINT_KEY = 'pcbs_has_session';
let memoryAccessToken = '';
let memoryRefreshToken = '';
try { window.localStorage.removeItem(ACCESS_KEY); } catch { /* private mode */ }

function readStored(key) {
  try { return window.localStorage.getItem(key) || ''; } catch { return ''; }
}
function writeStored(key, value) {
  try {
    if (value) window.localStorage.setItem(key, value);
    else window.localStorage.removeItem(key);
  } catch { /* private mode: memory copy still works for this tab */ }
}

export function setAuthTokens({ accessToken, refreshToken } = {}) {
  if (accessToken) {
    memoryAccessToken = accessToken;
    writeStored(ACCESS_KEY, ''); // purge any legacy persisted access token
  }
  if (refreshToken) { memoryRefreshToken = refreshToken; writeStored(REFRESH_KEY, refreshToken); }
  if (accessToken || refreshToken) writeStored(SESSION_HINT_KEY, '1');
}

/** True when a refresh attempt is worthwhile (stored refresh token, or a
 *  cookie session from a previous login on this browser). Guests skip
 *  the doomed /auth/refresh call entirely. */
export function hasStoredSession() {
  return Boolean(getRefreshToken() || readStored(SESSION_HINT_KEY));
}
export function getAccessToken() {
  return memoryAccessToken;
}
export function getRefreshToken() {
  if (!memoryRefreshToken) memoryRefreshToken = readStored(REFRESH_KEY);
  return memoryRefreshToken;
}
export function clearAuthTokens() {
  memoryAccessToken = '';
  memoryRefreshToken = '';
  writeStored(ACCESS_KEY, '');
  writeStored(REFRESH_KEY, '');
  writeStored(SESSION_HINT_KEY, '');
}

export const apiClient = axios.create({
  baseURL: env.apiBaseUrl,
  withCredentials: true,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

function currentLang() {
  try {
    const raw = window.localStorage.getItem('pathshala-cbs-ui');
    const lang = raw ? JSON.parse(raw)?.state?.lang : null;
    return lang === 'bn' ? 'bn' : 'en';
  } catch {
    return 'en';
  }
}

const FALLBACK_MESSAGES = {
  en: {
    timeout: 'The request timed out. Please try again.',
    network: 'Could not connect to the server.',
    unknown: 'An unknown error occurred.',
  },
  bn: {
    timeout: 'অনুরোধের সময়সীমা শেষ হয়ে গেছে। আবার চেষ্টা করুন।',
    network: 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।',
    unknown: 'অজানা একটি ত্রুটি ঘটেছে।',
  },
};

export function normalizeApiError(error) {
  const fallback = FALLBACK_MESSAGES[currentLang()];
  if (error && typeof error === 'object' && 'status' in error && 'message' in error && !axios.isAxiosError(error)) {
    return error;
  }
  if (axios.isAxiosError(error)) {
    const data = error.response?.data;
    return {
      status: error.response?.status ?? 0,
      message:
        data?.error ||
        data?.message ||
        (error.code === 'ECONNABORTED' ? fallback.timeout : fallback.network),
      code: data?.code || error.code || 'NETWORK_ERROR',
      details: data?.details || null,
    };
  }
  return {
    status: 0,
    message: error?.message || fallback.unknown,
    code: 'UNKNOWN_ERROR',
    details: null,
  };
}

// Let the browser set the multipart boundary for FormData uploads.
apiClient.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) {
    // Always overwrite: a retried request may still carry the expired
    // token from before the refresh.
    config.headers.Authorization = `Bearer ${token}`;
  }
  if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
    delete config.headers['Content-Type'];
  }
  return config;
});

let refreshHandler = null;

export function registerTokenRefreshHandler(handler) {
  refreshHandler = handler;
}

apiClient.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    const isUnauthorized = error.response?.status === 401;
    const isAuthRoute =
      originalRequest?.url?.includes('/auth/refresh') ||
      originalRequest?.url?.includes('/auth/google') ||
      originalRequest?.url?.includes('/auth/facebook') ||
      originalRequest?.url?.includes('/auth/login') ||
      originalRequest?.url?.includes('/auth/register') ||
      originalRequest?.url?.includes('/auth/logout');

    if (isUnauthorized && !isAuthRoute && originalRequest && !originalRequest._retry && refreshHandler && hasStoredSession()) {
      originalRequest._retry = true;
      try {
        await refreshHandler();
        const freshToken = getAccessToken();
        originalRequest.headers = originalRequest.headers || {};
        if (freshToken) originalRequest.headers.Authorization = `Bearer ${freshToken}`;
        else delete originalRequest.headers.Authorization;
        return apiClient(originalRequest);
      } catch (refreshError) {
        return Promise.reject(normalizeApiError(refreshError));
      }
    }

    return Promise.reject(normalizeApiError(error));
  }
);
