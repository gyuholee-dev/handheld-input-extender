// SPDX-License-Identifier: GPL-3.0-only
// What belongs to the desktop app alone: starting with the desktop session and staying in the tray when closed.
// Both are on unless chosen otherwise. The autostart is the entry itself (XDG autostart: there or not there), so what the
// desktop's own settings take away stays away; the app's file keeps the tray choice and that the autostart was set once.
import fs from 'node:fs';
import path from 'node:path';

/** Given to the app when the desktop session starts it. */
export const AUTOSTART = '--autostart';

const quote = (value) => `"${value.replace(/(["`$\\])/g, '\\$1')}"`;

/** `command`: the program and what it needs to run this app. */
export function createDesktopOptions({ entry, file, command }) {
  const saved = () => {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return {}; // not there yet
    }
  };
  const read = () => ({ autostart: fs.existsSync(entry), tray: saved().tray !== false });
  const write = (target, text) => {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  };
  const set = (patch) => {
    const kept = saved();
    if (typeof patch?.tray === 'boolean') kept.tray = patch.tray;
    if (typeof patch?.autostart === 'boolean') {
      kept.autostart = patch.autostart;
      if (patch.autostart) {
        write(entry, `[Desktop Entry]\nType=Application\nName=Input Extender\nExec=${[...command.map(quote), AUTOSTART].join(' ')}\n`);
      } else {
        fs.rmSync(entry, { force: true });
      }
    }
    write(file, JSON.stringify(kept));
    return read();
  };
  return {
    read,
    set,
    /** On the first start: the autostart is not there yet although it is on by default. */
    init() {
      if (saved().autostart === undefined) set({ autostart: true });
    },
  };
}
