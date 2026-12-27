import { create } from 'zustand';
import { authApi } from '@/services/api';
import { registerTokenRefreshHandler } from '@/services/apiClient';
import { disconnectSocket } from '@/services/socketClient';

/**
 * Cookie-session auth store (Phase 12).
 * Tokens stay exclusively in HTTP-only cookies managed by the backend —
 * never stored in localStorage. Session is checked via GET /auth/me on
 * app load; a 401 on any API call triggers one POST /auth/refresh retry
 * through the registered refresh handler.
 */
let refreshPromise = null;

export const useAuthStore = create((set, get) => ({
  user: null,
  isAuthenticated: false,
  isCheckingAuth: true,
  authError: null,

  setUser: (user) =>
    set({
      user,
      isAuthenticated: Boolean(user),
      isCheckingAuth: false,
      authError: null,
    }),

  setCheckingAuth: (isCheckingAuth) => set({ isCheckingAuth }),

  setAuthError: (authError) => set({ authError }),

  clearSession: () =>
    set({
      user: null,
      isAuthenticated: false,
      isCheckingAuth: false,
      authError: null,
    }),

  /** App-load session check. 401/offline simply means "not signed in". */
  checkSession: async () => {
    set({ isCheckingAuth: true });
    try {
      const user = await authApi.me();
      get().setUser(user);
      return user;
    } catch {
      set({ user: null, isAuthenticated: false, isCheckingAuth: false });
      return null;
    }
  },

  login: async ({ email, password }) => {
    const user = await authApi.login({ email, password });
    get().setUser(user);
    return user;
  },

  register: async (payload) => {
    const user = await authApi.register(payload);
    get().setUser(user);
    return user;
  },

  googleLogin: async (credential) => {
    const { user, isNewUser } = await authApi.google(credential);
    get().setUser(user);
    return { user, isNewUser };
  },

  facebookLogin: async (accessToken) => {
    const { user, isNewUser } = await authApi.facebook(accessToken);
    get().setUser(user);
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
