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
 * response also returns tokens which we keep in memory + localStorage and
 * send as a Bearer header. Cookies remain the primary path where allowed.
 */
const ACCESS_KEY = 'pcbs_access_token';
const REFRESH_KEY = 'pcbs_refresh_token';
let memoryAccessToken = '';
let memoryRefreshToken = '';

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
  if (accessToken) { memoryAccessToken = accessToken; writeStored(ACCESS_KEY, accessToken); }
  if (refreshToken) { memoryRefreshToken = refreshToken; writeStored(REFRESH_KEY, refreshToken); }
}
export function getAccessToken() {
  if (!memoryAccessToken) memoryAccessToken = readStored(ACCESS_KEY);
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
}

export const apiClient = axios.create({
  baseURL: env.apiBaseUrl,
  withCredentials: true,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

export function normalizeApiError(error) {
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
        (error.code === 'ECONNABORTED'
          ? 'অনুরোধের সময়সীমা শেষ হয়ে গেছে। আবার চেষ্টা করুন।'
          : 'সার্ভারের সাথে সংযোগ স্থাপন করা যায়নি।'),
      code: data?.code || error.code || 'NETWORK_ERROR',
      details: data?.details || null,
    };
  }
  return {
    status: 0,
    message: error?.message || 'অজানা একটি ত্রুটি ঘটেছে।',
    code: 'UNKNOWN_ERROR',
    details: null,
  };
}

// Let the browser set the multipart boundary for FormData uploads.
apiClient.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token && !config.headers.Authorization) {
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
      originalRequest?.url?.includes('/auth/login') ||
      originalRequest?.url?.includes('/auth/register') ||
      originalRequest?.url?.includes('/auth/logout');

    if (isUnauthorized && !isAuthRoute && originalRequest && !originalRequest._retry && refreshHandler) {
      originalRequest._retry = true;
      try {
        await refreshHandler();
        return apiClient(originalRequest);
      } catch (refreshError) {
        return Promise.reject(normalizeApiError(refreshError));
      }
    }

    return Promise.reject(normalizeApiError(error));
  }
);
