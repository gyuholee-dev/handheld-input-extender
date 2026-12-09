// SPDX-License-Identifier: GPL-3.0-only
// The desktop app in its mode for the built-in panel (--panel): the page the daemon serves (#panel) drawn offscreen, by the CPU
// (the benchmark showed that costs the game least), and every frame written to a file for the daemon, which hands it to hix-panel.
// The daemon starts it as the desktop user with the lowest priority and ends it by closing its input. Output: `F <file>` for a
// frame, FAILED / SIZE when something is wrong.
import path from 'node:path';
import readline from 'node:readline';
import { app, BrowserWindow } from 'electron';
import { createFrameSink, parseArguments } from './panel-frames.js';

export function runPanel() {
  const { url, width, height, fps, dir } = parseArguments(process.argv);
  const say = (line) => process.stdout.write(`${line}\n`);
  app.disableHardwareAcceleration();
  app.commandLine.appendSwitch('disable-background-timer-throttling');
  app.commandLine.appendSwitch('disable-renderer-backgrounding');
  app.setPath('userData', path.join(dir, 'profile')); // its own: the window of the app has the lock on the usual one
  app.whenReady().then(() => {
    const sink = createFrameSink({ dir, width, height, say });
    const win = new BrowserWindow({ width, height, show: false, useContentSize: true,
      webPreferences: { offscreen: true, backgroundThrottling: false, sandbox: true, contextIsolation: true, nodeIntegration: false } });
    win.webContents.setFrameRate(fps);
    win.webContents.on('paint', (_event, _dirty, image) => sink.paint(image));
    win.webContents.on('did-fail-load', (_event, code, text) => {
      if (code === -3) return; // a load that was cut short by another
      say(`FAILED ${code} ${text}`);
      setTimeout(() => void win.loadURL(url), 2000); // the daemon's page is not served yet
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    void win.loadURL(url);
    readline.createInterface({ input: process.stdin }).on('line', (line) => { if (line.trim() === 'quit') app.quit(); }).on('close', () => app.quit());
  });
  app.on('window-all-closed', () => app.quit());
}
