import axios from 'axios';
import { env } from '@/config/env';

/**
 * Shared Axios instance.
 * Uses relative `/api/v1` in development (proxied by Vite) so HTTP-only
 * cookies work cleanly without hardcoding backend origins.
 */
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
