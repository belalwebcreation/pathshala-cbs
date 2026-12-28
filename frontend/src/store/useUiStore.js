import { create } from 'zustand';
import { persist } from 'zustand/middleware';

function applyThemeClass(theme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'dark') {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

function applyLanguageAttr(lang) {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
}

export const useUiStore = create(
  persist(
    (set, get) => ({
      theme: 'light', // Light by default for new users; saved choice wins
      lang: 'en',
      sidebarOpen: false,

      initUi: () => {
        const { theme, lang } = get();
        applyThemeClass(theme);
        applyLanguageAttr(lang);
      },

      setTheme: (theme) => {
        applyThemeClass(theme);
        set({ theme });
      },

      toggleTheme: () => {
        const next = get().theme === 'dark' ? 'light' : 'dark';
        applyThemeClass(next);
        set({ theme: next });
      },

      setLang: (lang) => {
        applyLanguageAttr(lang);
        set({ lang });
      },

      toggleLang: () => {
        const next = get().lang === 'bn' ? 'en' : 'bn';
        applyLanguageAttr(next);
        set({ lang: next });
      },

      setSidebarOpen: (open) => set({ sidebarOpen: open }),
      toggleSidebar: () => set((state) => ({ sidebarOpen: !state.sidebarOpen })),
    }),
    {
      name: 'pathshala-cbs-ui',
      partialize: (state) => ({ theme: state.theme, lang: state.lang }),
      onRehydrateStorage: () => (state) => {
        if (state) {
          applyThemeClass(state.theme);
          applyLanguageAttr(state.lang);
        }
      },
    }
  )
);
