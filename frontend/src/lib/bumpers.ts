// SPDX-License-Identifier: GPL-3.0-only
// LB and RB step through a row of tabs. They arrive as Shift+Tab and Tab (electron/control.js), as from a keyboard.
import { TYPING } from './typing';

/** Calls `move(-1)` for Shift+Tab and `move(1)` for Tab; returns how to stop. `move` returns false when its tabs are not the
 * ones on top: the key then does what the browser makes of it, as it does in a text field. */
export function onBumper(move: (step: -1 | 1) => boolean): () => void {
  const down = (event: KeyboardEvent) => {
    if (event.key !== 'Tab' || event.ctrlKey || event.altKey || event.metaKey || (event.target as Element).matches(TYPING)) return;
    if (event.repeat) {
      event.preventDefault(); // a held key steps once
      return;
    }
    if (!move(event.shiftKey ? -1 : 1)) return;
    event.preventDefault(); // the focus does not go on by itself
  };
  window.addEventListener('keydown', down);
  return () => window.removeEventListener('keydown', down);
}
