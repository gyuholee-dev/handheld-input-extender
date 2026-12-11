// SPDX-License-Identifier: GPL-3.0-only
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { createDesktopOptions } from '../../electron/desktop-options.js';

const make = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hix-options-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const entry = path.join(dir, 'autostart', 'app.desktop');
  return { entry, options: createDesktopOptions({ entry, file: path.join(dir, 'app', 'options.json'), command: ['/opt/an app/run'] }) };
};

test('both are on until chosen: the first start makes the entry', (t) => {
  const { entry, options } = make(t);
  assert.deepEqual(options.read(), { autostart: false, tray: true });
  options.init();
  assert.deepEqual(options.read(), { autostart: true, tray: true });
  assert.match(fs.readFileSync(entry, 'utf8'), /^Exec="\/opt\/an app\/run" --autostart$/m);
});

test('what was switched off or taken away stays so, and each choice leaves the other', (t) => {
  const { entry, options } = make(t);
  options.init();
  assert.deepEqual(options.set({ tray: false }), { autostart: true, tray: false });
  assert.deepEqual(options.set({ autostart: false }), { autostart: false, tray: false });
  assert.equal(fs.existsSync(entry), false);
  options.init();
  assert.equal(fs.existsSync(entry), false);
  options.set({ autostart: true });
  fs.rmSync(entry); // by the desktop's own settings
  options.init();
  assert.deepEqual(options.read(), { autostart: false, tray: false });
});
