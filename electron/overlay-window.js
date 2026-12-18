// SPDX-License-Identifier: GPL-3.0-only
// The app in game mode as a layer over what is on screen: gamescope draws a window marked STEAM_OVERLAY over the game or
// Steam's screens, which show through where the page is see-through, blurred by gamescope, and gives it the input.
import { execFileSync } from 'node:child_process';

const STEAM = 769;
const BLUR_RADIUS = 36; // the strongest: gamescope has no wider kernel, larger numbers blur the same
const BLUR_WHILE_OVERLAY = 1;
const BLUR = ['GAMESCOPE_BLUR_RADIUS', 'GAMESCOPE_BLUR_MODE'];

const xprop = (...args) => execFileSync('xprop', args, { encoding: 'utf8' });
const readRoot = (name) => /= (\d+)/.exec(xprop('-root', name))?.[1];
const setRoot = (name, value) => {
  if (value === undefined) xprop('-root', '-remove', name);
  else xprop('-root', '-f', name, '32c', '-set', name, String(value));
};

/** While the window is shown it is the layer on top. */
export function showAsOverlay(win) {
  const id = String(win.getNativeWindowHandle().readUInt32LE(0));
  const mark = (values) => {
    for (const [name, value] of Object.entries(values)) xprop('-id', id, '-f', name, '32c', '-set', name, String(value));
  };
  let before = null; // the blur as it was
  const restore = () => {
    if (!before) return;
    before.forEach((value, index) => setRoot(BLUR[index], value));
    before = null;
  };
  win.on('show', () => {
    if (before) return;
    mark({ STEAM_OVERLAY: 1, STEAM_INPUT_FOCUS: 1, STEAM_GAME: STEAM });
    before = BLUR.map(readRoot);
    setRoot('GAMESCOPE_BLUR_RADIUS', BLUR_RADIUS);
    setRoot('GAMESCOPE_BLUR_MODE', BLUR_WHILE_OVERLAY); // under a picture too: without it gamescope does not draw the layer
  });
  win.on('hide', () => {
    mark({ STEAM_OVERLAY: 0, STEAM_INPUT_FOCUS: 0 });
    restore();
  });
  win.on('closed', restore);
}
