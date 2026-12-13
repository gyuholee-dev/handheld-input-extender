// SPDX-License-Identifier: GPL-3.0-only
// LB and RB step through a row of tabs. They arrive as Page Up and Page Down (electron/control.js), as from a keyboard.
const PAGES: Record<string, -1 | 1> = { PageUp: -1, PageDown: 1 };

/** Calls `move(-1)` for Page Up and `move(1)` for Page Down; returns how to stop. */
export function onBumper(move: (step: -1 | 1) => void): () => void {
  const down = (event: KeyboardEvent) => {
    const page = PAGES[event.code];
    if (!page) return;
    event.preventDefault(); // nothing scrolls with it
    if (!event.repeat) move(page);
  };
  window.addEventListener('keydown', down);
  return () => window.removeEventListener('keydown', down);
}
