// SPDX-License-Identifier: GPL-3.0-only
// The app's own mapping of the controller. While the window has the focus and no text is being typed, the daemon takes the
// buttons from everything else and tells them here; each becomes the key the page handles anyway.
import { followDaemon } from './daemon-client.js';

export const KEYS = {
  South: 'Enter', East: 'Escape', West: 'Space', // A, B, Y
  LeftBumper: 'Shift+Tab', RightBumper: 'Tab',
  RightPaddle1: 'PageUp', RightPaddle2: 'PageDown', // Y3, M3
  DPadUp: 'Up', DPadDown: 'Down', DPadLeft: 'Left', DPadRight: 'Right',
};
const ARROWS = new Set(['Up', 'Down', 'Left', 'Right']);
export const REPEAT_DELAY_MS = 400, REPEAT_EVERY_MS = 90; // of a held direction, as a keyboard repeats

/** `send(event)` gets what webContents.sendInputEvent takes. */
export function createPad(send) {
  const held = new Map(); // key -> what stops its repeating
  const event = (type, key, more = []) => {
    const [keyCode, ...modifiers] = key.split('+').reverse();
    send({ type, keyCode, modifiers: [...modifiers.map((name) => name.toLowerCase()), ...more] });
  };
  const down = (keyCode, repeat) => {
    event('keyDown', keyCode, repeat ? ['isautorepeat'] : []);
    if (keyCode === 'Enter') send({ type: 'char', keyCode: '\r' }); // what presses a button with the focus
  };
  const up = (keyCode) => {
    if (!held.has(keyCode)) return;
    held.get(keyCode)();
    held.delete(keyCode);
    event('keyUp', keyCode);
  };
  return {
    /** an event of the daemon; null: the stream is gone, and with it whatever would let go */
    heard(event) {
      if (!event) { this.release(); return; }
      const key = KEYS[event.source];
      if (!key) return;
      if (!event.pressed) { up(key); return; }
      if (held.has(key)) return;
      let timer = null;
      if (ARROWS.has(key)) {
        timer = setTimeout(() => { timer = setInterval(() => down(key, true), REPEAT_EVERY_MS); }, REPEAT_DELAY_MS);
      }
      held.set(key, () => { clearTimeout(timer); clearInterval(timer); });
      down(key, false);
    },
    release() { for (const key of [...held.keys()]) up(key); },
  };
}

/** Follows the window: returns `typing(on)`, told by the page. */
// `here` says when the window is the one being worked: a layer of gamescope gets no focus, so it says while it is shown
export function controlWindow(win, follow = followDaemon, path = '/api/control', here = () => win.isFocused()) {
  const pad = createPad((event) => { if (!win.isDestroyed()) win.webContents.sendInputEvent(event); });
  let typing = false;
  let leave = null;
  const look = () => {
    const wanted = !win.isDestroyed() && here() && !typing;
    if (wanted && !leave) leave = follow((event) => pad.heard(event), { path });
    else if (!wanted && leave) {
      leave();
      leave = null;
      pad.release();
    }
  };
  for (const name of ['focus', 'blur', 'show', 'hide', 'closed']) win.on(name, look);
  win.webContents.on('did-start-loading', () => { typing = false; look(); });
  look();
  return (on) => { typing = on; look(); };
}
