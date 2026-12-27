import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { useAuthStore } from '@/store/useAuthStore';

/**
 * Facebook-style chat dock state: up to N open windows docked at the
 * bottom, extra chats minimized to a round avatar stack bottom-right.
 * Layout-level + sessionStorage so windows survive page navigation.
 * windows: [{ id, minimized }] in open order (oldest first).
 */
export const useChatDockStore = create(
  persist(
    (set) => ({
      windows: [],
      focusedId: null,

      openChat: (id, maxOpen = 3) => {
        if (!id) return;
        set((state) => {
          let windows = state.windows.some((w) => w.id === id)
            ? state.windows.map((w) => (w.id === id ? { ...w, minimized: false } : w))
            : [...state.windows, { id, minimized: false }];
          // Minimize oldest open windows beyond the limit (never the new one).
          let openCount = windows.filter((w) => !w.minimized).length;
          windows = windows.map((w) => {
            if (!w.minimized && w.id !== id && openCount > maxOpen) {
              openCount -= 1;
              return { ...w, minimized: true };
            }
            return w;
          });
          return { windows, focusedId: id };
        });
      },

      minimizeChat: (id) =>
        set((state) => ({
          windows: state.windows.map((w) => (w.id === id ? { ...w, minimized: true } : w)),
          focusedId: state.focusedId === id ? null : state.focusedId,
        })),

      closeChat: (id) =>
        set((state) => ({
          windows: state.windows.filter((w) => w.id !== id),
          focusedId: state.focusedId === id ? null : state.focusedId,
        })),

      focusChat: (id) => set({ focusedId: id }),

      clearDock: () => set({ windows: [], focusedId: null }),
    }),
    {
      name: 'pathshala-chat-dock',
      storage: createJSONStorage(() => sessionStorage),
      partialize: (state) => ({ windows: state.windows }),
    }
  )
);

// Never leak one account's open chats into the next account.
let lastAuthUserId = useAuthStore.getState().user?.id || '';
useAuthStore.subscribe((state) => {
  const nextId = state.user?.id || '';
  if (nextId !== lastAuthUserId) {
    lastAuthUserId = nextId;
    useChatDockStore.getState().clearDock();
  }
});
