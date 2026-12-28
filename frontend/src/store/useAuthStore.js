import { create } from 'zustand';
import { authApi } from '@/services/api';
import { clearAuthTokens, registerTokenRefreshHandler } from '@/services/apiClient';
import { disconnectSocket } from '@/services/socketClient';
import { useUiStore } from '@/store/useUiStore';

/**
 * Auth store. Primary session = HTTP-only cookies; because the frontend
 * (pages.dev) and API (onrender.com) are cross-site, mobile Chrome may
 * block those third-party cookies, so login responses also return tokens
 * kept by apiClient (memory + localStorage) and sent as Bearer headers.
 *
 * Two mobile-login safeguards:
 * 1. Every login is verified with GET /auth/me before the user state is
 *    set — the welcome toast/navigation only happen for a real session.
 * 2. A generation counter stops a slow app-load checkSession (started
 *    before login) from overwriting the fresh login when it finally
 *    resolves with 401 — that race bounced users back to /login right
 *    after the welcome toast.
 */
let refreshPromise = null;
let authGeneration = 0;

export const useAuthStore = create((set, get) => ({
  user: null,
  isAuthenticated: false,
  isCheckingAuth: true,
  authError: null,

  setUser: (user) => {
    authGeneration += 1;
    set({
      user,
      isAuthenticated: Boolean(user),
      isCheckingAuth: false,
      authError: null,
    });
  },

  setCheckingAuth: (isCheckingAuth) => set({ isCheckingAuth }),

  setAuthError: (authError) => set({ authError }),

  clearSession: () => {
    authGeneration += 1;
    clearAuthTokens();
    set({
      user: null,
      isAuthenticated: false,
      isCheckingAuth: false,
      authError: null,
    });
  },

  /** App-load session check. 401/offline simply means "not signed in",
   *  but never clobber a login that completed while this was in flight. */
  checkSession: async () => {
    const generation = authGeneration;
    if (!get().user) set({ isCheckingAuth: true });
    try {
      const user = await authApi.me();
      if (generation !== authGeneration) return get().user;
      get().setUser(user);
      return user;
    } catch (error) {
      if (generation !== authGeneration) return get().user;
      if (error?.status === 401) clearAuthTokens();
      set({ user: null, isAuthenticated: false, isCheckingAuth: false });
      return null;
    }
  },

  /** Verify the just-issued session really works before entering the app. */
  verifyAndSetUser: async () => {
    const verified = await authApi.me();
    if (!verified?.id) {
      throw {
        status: 401,
        message:
          useUiStore.getState().lang === 'bn'
            ? 'লগইন সেশন তৈরি হয়নি। আবার চেষ্টা করুন।'
            : 'Login session could not be created. Please try again.',
      };
    }
    get().setUser(verified);
    return verified;
  },

  login: async ({ email, password }) => {
    await authApi.login({ email, password });
    return get().verifyAndSetUser();
  },

  register: async (payload) => {
    await authApi.register(payload);
    return get().verifyAndSetUser();
  },

  googleLogin: async (credential) => {
    const { isNewUser } = await authApi.google(credential);
    const user = await get().verifyAndSetUser();
    return { user, isNewUser };
  },

  facebookLogin: async (accessToken) => {
    const { isNewUser } = await authApi.facebook(accessToken);
    const user = await get().verifyAndSetUser();
    return { user, isNewUser };
  },

  facebookCodeLogin: async (code, redirectUri) => {
    const { isNewUser } = await authApi.facebookCode(code, redirectUri);
    const user = await get().verifyAndSetUser();
    return { user, isNewUser };
  },

  /** Single-flight refresh used by the axios 401 interceptor. */
  refreshSession: async () => {
    if (!refreshPromise) {
      refreshPromise = authApi
        .refresh()
        .then((user) => {
          get().setUser(user);
          return user;
        })
        .catch((error) => {
          get().clearSession();
          disconnectSocket();
          throw error;
        })
        .finally(() => {
          refreshPromise = null;
        });
    }
    return refreshPromise;
  },

  /** Revoke every session on every device, then clear this one. */
  logoutAll: async () => {
    try {
      await authApi.logoutAll();
    } finally {
      disconnectSocket();
      get().clearSession();
    }
  },

  logout: async () => {
    try {
      await authApi.logout();
    } finally {
      disconnectSocket();
      get().clearSession();
    }
  },
}));

registerTokenRefreshHandler(() => useAuthStore.getState().refreshSession());
