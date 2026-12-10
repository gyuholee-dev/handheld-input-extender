// SPDX-License-Identifier: GPL-3.0-only
// The desktop app in its mode for the built-in panel (--panel): the page the daemon serves (#panel) drawn offscreen, by the CPU
// (the benchmark showed that costs the game least), and what each frame changed written to a file for the daemon, which hands it to hix-panel.
// The daemon starts it as the desktop user with the lowest priority and ends it by closing its input. Output: `F <area>` for a
// frame, FAILED / SIZE when something is wrong. Input: `touch <fingers>` for what the fingers on the page are now, `pause` / `resume` (the screen
// is dark, or lit again), and `quit`.
import path from 'node:path';
import readline from 'node:readline';
import { app, BrowserWindow } from 'electron';
import { createFrameSink, parseArguments, touchEvents } from './panel-frames.js';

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
    win.webContents.on('paint', (_event, dirty, image) => sink.paint(image, dirty));
    win.webContents.on('did-fail-load', (_event, code, text) => {
      if (code === -3) return; // a load that was cut short by another
      say(`FAILED ${code} ${text}`);
      setTimeout(() => void win.loadURL(url), 2000); // the daemon's page is not served yet
    });
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    void win.loadURL(url);
    // touches go in through the debugger protocol: the page gets them as it would from a touchscreen
    win.webContents.debugger.attach('1.3');
    let fingers = [];
    const touch = (now) => {
      for (const event of touchEvents(fingers, now, width, height)) {
        win.webContents.debugger.sendCommand('Input.dispatchTouchEvent', event).catch((error) => say(`FAILED touch ${error.message}`));
      }
      fingers = now;
    };
    readline.createInterface({ input: process.stdin }).on('line', (line) => {
      if (line.startsWith('touch ')) touch(JSON.parse(line.slice(6)));
      else if (line === 'pause') win.webContents.stopPainting();
      else if (line === 'resume') {
        win.webContents.startPainting();
        win.webContents.invalidate(); // what changed meanwhile was not drawn
      }
      else if (line.trim() === 'quit') app.quit();
    }).on('close', () => app.quit());
  });
  app.on('window-all-closed', () => app.quit());
}
