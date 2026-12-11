// SPDX-License-Identifier: GPL-3.0-only
// The desktop shell: one window showing the app, and the way to the daemon for it.
//   HIX_DEV_URL      load the page from the Vite server instead of the built files
//   HIX_API_URL      the daemon's address (default http://127.0.0.1:9475)
//   HIX_TOKEN_FILE   where its token is (default /run/handheld-input-extender/token)
//   HIX_SMOKE=1      a self check: the window is not shown, the page's text is printed after loading and the app quits
//   --panel          not the app: the page of the built-in panel drawn offscreen for the daemon (panel.js)
import path from 'node:path';
import { app, BrowserWindow, ipcMain, nativeTheme, shell } from 'electron';
import { createDaemonClient, followDaemon } from './daemon-client.js';

const DEV_URL = process.env.HIX_DEV_URL;
const SMOKE = process.env.HIX_SMOKE === '1';
const root = path.join(import.meta.dirname, '..');

function createWindow() {
  const win = new BrowserWindow({
    width: 1100,
    height: 720,
    minWidth: 640,
    minHeight: 480,
    show: false,
    title: 'Input Extender',
    icon: path.join(import.meta.dirname, 'assets', 'icon.png'),
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#1c1c1c' : '#ebebeb',
    frame: false, // the page's header is the title bar and has the window buttons
    webPreferences: { preload: path.join(import.meta.dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false },
  });
  win.removeMenu(); // else letting Alt go (the controller's RB) brings up Electron's menu
  if (SMOKE) {
    win.webContents.once('did-finish-load', async () => {
      await new Promise((resolve) => setTimeout(resolve, 2000));
      console.log(`[smoke] ${(await win.webContents.executeJavaScript('document.body.innerText')).replace(/\n+/g, ' | ')}`);
      app.quit();
    });
  } else {
    win.once('ready-to-show', () => win.show());
  }
  // the app is one page: nothing else is opened in it
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  if (DEV_URL) void win.loadURL(DEV_URL);
  else void win.loadFile(path.join(root, 'frontend', 'dist', 'index.html'));
  return win;
}

if (process.argv.includes('--panel')) {
  (await import('./panel.js')).runPanel();
} else if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  const request = createDaemonClient();
  let win = null;
  // what goes wrong around the page goes into the daemon's log (the page logs its own)
  const log = (level, message) => void request('POST', '/api/log', { source: 'desktop', records: [{ level, message: String(message).slice(0, 4000) }] });
  process.on('uncaughtExceptionMonitor', (error) => log('error', `desktop app: ${error.stack ?? error}`));
  app.on('render-process-gone', (_event, _contents, details) => log('error', `the page's process ended: ${details.reason} (${details.exitCode})`));
  app.on('child-process-gone', (_event, details) => log('warn', `a helper process ended: ${details.type} ${details.reason}`));
  app.on('web-contents-created', (_event, contents) => {
    contents.on('unresponsive', () => log('warn', 'the window does not answer'));
    contents.on('responsive', () => log('info', 'the window answers again'));
    contents.on('did-fail-load', (_failed, code, text) => log('error', `the page did not load: ${code} ${text}`));
  });
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    ipcMain.on('window', (event, action) => {
      const from = BrowserWindow.fromWebContents(event.sender);
      if (!from) return;
      if (action === 'minimize') from.minimize();
      else if (action === 'maximize') from.isMaximized() ? from.unmaximize() : from.maximize();
      else if (action === 'close') from.close();
    });
    ipcMain.handle('daemon:request', (_event, method, apiPath, body) => request(method, apiPath, body));
    // one stream for the whole app; a page that (re)loads gets the last state at once
    let last;
    let line;
    const tellAll = (channel, value) => { for (const each of BrowserWindow.getAllWindows()) each.webContents.send(channel, value); };
    followDaemon((state) => { last = state; tellAll('daemon:state', state); }, { logged: (value) => { line = value; tellAll('daemon:log', value); } });
    ipcMain.on('daemon:subscribe', (event) => {
      if (last !== undefined) event.sender.send('daemon:state', last);
      if (line !== undefined) event.sender.send('daemon:log', line);
    });
    win = createWindow();
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) win = createWindow(); });
  });
  app.on('window-all-closed', () => app.quit());
}
