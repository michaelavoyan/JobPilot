import { create } from "zustand";

export type Theme = "system" | "light" | "dark";

const KEY = "jobpilot.theme.v1";

const media = (): MediaQueryList | null =>
  typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)")
    : null;

export function storedTheme(): Theme {
  try {
    const value = localStorage.getItem(KEY);
    if (value === "light" || value === "dark" || value === "system") return value;
  } catch {
    /* private mode may forbid storage */
  }
  return "system";
}

/** "system" resolves against the OS preference; the other two are explicit. */
export function resolvedTheme(theme: Theme): "light" | "dark" {
  if (theme !== "system") return theme;
  return media()?.matches ? "dark" : "light";
}

export function applyTheme(theme: Theme): void {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = resolvedTheme(theme);
}

interface ThemeStore {
  theme: Theme;
  set: (theme: Theme) => void;
}

export const useThemeStore = create<ThemeStore>((set) => ({
  theme: storedTheme(),
  set: (theme) => {
    try {
      localStorage.setItem(KEY, theme);
    } catch {
      /* the choice still applies to this page */
    }
    applyTheme(theme);
    set({ theme });
  },
}));

/**
 * Called once before the first render, so the page never paints the wrong
 * theme. A system choice follows the OS for as long as the page is open.
 */
export function initTheme(): void {
  applyTheme(storedTheme());
  media()?.addEventListener?.("change", () => {
    if (useThemeStore.getState().theme === "system") applyTheme("system");
  });
}
