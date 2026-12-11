// SPDX-License-Identifier: GPL-3.0-only
// Dark, light or as the system says. Kept by the screen that is looked at (the desktop app, a browser of the web access),
// not by the daemon: each has its own.
import { create } from 'zustand';

export const THEMES = ['system', 'dark', 'light'] as const;
export type Theme = (typeof THEMES)[number];

const KEY = 'theme';

const apply = (theme: Theme) => { document.documentElement.dataset.theme = theme; }; // styles/_tokens.scss

export const useTheme = create<{ theme: Theme; setTheme: (theme: Theme) => void }>((set) => ({
  theme: 'system',
  setTheme: (theme) => {
    localStorage.setItem(KEY, theme);
    apply(theme);
    set({ theme });
  },
}));

/** Puts the kept theme on before the first drawing. */
export function startTheme(): void {
  const kept = THEMES.find((theme) => theme === localStorage.getItem(KEY)) ?? 'system';
  apply(kept);
  useTheme.setState({ theme: kept });
}
