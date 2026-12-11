// SPDX-License-Identifier: GPL-3.0-only
// LB and RB of the controller, which send the left Ctrl and the left Alt in Steam's desktop layouts. A key counts when it
// is let go with nothing else pressed meanwhile, so that shortcuts with Ctrl or Alt stay what they are.

/** Calls `move(-1)` for LB and `move(1)` for RB; returns how to stop. */
export function onBumper(move: (step: -1 | 1) => void): () => void {
  let alone: string | null = null;
  const down = (event: KeyboardEvent) => {
    if (event.repeat) return;
    alone = event.code === 'ControlLeft' || event.code === 'AltLeft' ? event.code : null;
  };
  const up = (event: KeyboardEvent) => {
    if (event.code !== alone) return;
    alone = null;
    event.preventDefault();
    move(event.code === 'ControlLeft' ? -1 : 1);
  };
  const other = () => { alone = null; };
  window.addEventListener('keydown', down);
  window.addEventListener('keyup', up);
  window.addEventListener('pointerdown', other);
  window.addEventListener('blur', other);
  return () => {
    window.removeEventListener('keydown', down);
    window.removeEventListener('keyup', up);
    window.removeEventListener('pointerdown', other);
    window.removeEventListener('blur', other);
  };
}
