// SPDX-License-Identifier: GPL-3.0-only
// The desktop shell: one window showing the app, and the way to the daemon for it.
// It can start with the desktop session and, closed, stay in the tray (desktop-options.js).
//   HIX_DEV_URL      load the page from the Vite server instead of the built files
//   HIX_API_URL      the daemon's address (default http://127.0.0.1:9475)
//   HIX_TOKEN_FILE   where its token is (default /run/handheld-input-extender/token)
//   HIX_SMOKE=1      a self check: the window is not shown, the page's text is printed after loading and the app quits
//   --game-mode      started by the plugin's button in game mode: a layer over the screen (overlay-window.js), no tray. Closing it, and
//                    Steam opening one of its menus, hide the window; the app stays for the button to bring it back
//   --panel          not the app: the page of the built-in panel drawn offscreen for the daemon (panel.js)
import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, ipcMain, Menu, nativeTheme, screen, shell, Tray } from 'electron';
import { controlWindow } from './control.js';
import { createDaemonClient, followCapture, followDaemon } from './daemon-client.js';
import { AUTOSTART, createDesktopOptions } from './desktop-options.js';
import { setBackdrop, takePicture } from './backdrop.js';
import { showAsOverlay } from './overlay-window.js';

const DEV_URL = process.env.HIX_DEV_URL;
const SMOKE = process.env.HIX_SMOKE === '1';
const GAME_MODE = process.argv.includes('--game-mode');
const root = path.join(import.meta.dirname, '..');
const icon = path.join(import.meta.dirname, 'assets', 'icon.png');
const trayIcon = path.join(import.meta.dirname, 'assets', 'tray.png');       // app-title-outline

function createWindow({ hidden = false } = {}) {
  const win = new BrowserWindow({
    // in game mode the screen's own place and size from the start: gamescope goes on placing the pointer and touches by where
    // the window was first shown, so a window moved there afterwards takes them beside what is drawn
    ...(GAME_MODE ? screen.getPrimaryDisplay().bounds : { width: 1100, height: 720 }),
    minWidth: 360,
    minHeight: 480,
    show: false,
    title: 'Input Extender',
    icon,
    transparent: GAME_MODE, // what is behind the layer shows through
    backgroundColor: GAME_MODE ? '#00000000' : nativeTheme.shouldUseDarkColors ? '#1c1c1c' : '#ebebeb',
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
  } else if (!hidden) {
    win.once('ready-to-show', () => win.show());
  }
  // the app is one page: nothing else is opened in it
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  if (DEV_URL) void win.loadURL(DEV_URL);
  // over the game the page is see-through (electron/overlay-window.js)
  else void win.loadFile(path.join(root, 'frontend', 'dist', 'index.html'), GAME_MODE ? { search: 'overlay' } : undefined);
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
  // a picture of the screen, over Steam's screens as over a game, taken at every opening for the daemon to keep (the web screens lie over
  // the last one). Under the app's own page it goes with the daemon's setting that stops games. It is taken after the window is shown, so
  // that opening does not wait for it: it is of what is under the layer alone
  const picture = async () => {
    const { data: state } = await request('GET', '/api/state');
    const taken = await takePicture();
    if (taken) void request('PUT', '/api/backdrop', { image: taken });
    if (win.isDestroyed() || !win.isVisible()) return;      // hidden meanwhile: it is not to be seen the next time
    await setBackdrop(win, state?.settings?.freeze_game ? taken : null);
  };
  const showWindow = () => {
    if (!win || win.isDestroyed()) return;
    const opening = GAME_MODE && !win.isVisible();
    win.show();
    // over the whole screen. Asked for only now: asked for when the window is made, it is put on screen at once
    if (GAME_MODE) win.setFullScreen(true);
    if (win.isMinimized()) win.restore();
    win.focus();
    if (opening) picture().catch((error) => log('warn', `no picture of the screen: ${error.message}`));
  };
  app.on('second-instance', showWindow); // started again while it runs (it may be in the tray)
  if (GAME_MODE) app.commandLine.appendSwitch('enable-transparent-visuals');
  app.whenReady().then(() => {
    const options = createDesktopOptions({
      entry: path.join(app.getPath('appData'), 'autostart', 'handheld-input-extender.desktop'),
      file: path.join(app.getPath('userData'), 'options.json'),
      command: app.isPackaged ? [process.execPath] : [process.execPath, app.getAppPath()],
    });
    // the tray's icon is there as long as closing goes there
    let tray = null;
    const placeTray = (wanted) => {
      if (wanted && !tray) {
        tray = new Tray(trayIcon);
        tray.setToolTip('Input Extender');
        tray.setContextMenu(Menu.buildFromTemplate([{ label: '열기', click: showWindow }, { label: '종료', click: () => app.quit() }]));
        tray.on('click', showWindow);
      } else if (!wanted && tray) {
        tray.destroy();
        tray = null;
        showWindow(); // without the icon a hidden window could not be reached
      }
    };
    ipcMain.handle('desktop:options', () => options.read());
    ipcMain.handle('desktop:set', (_event, patch) => {
      const now = options.set(patch);
      if (typeof patch?.tray === 'boolean') placeTray(now.tray);
      return now;
    });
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
    // the screen that waits for a button: ended by the page, and by the page going away or out of sight
    let capture = null;
    const release = () => { capture?.(); capture = null; };
    ipcMain.on('capture:start', (event) => {
      release();
      const page = event.sender;
      capture = followCapture((value) => { if (!page.isDestroyed()) page.send('daemon:capture', value); });
      const window = BrowserWindow.fromWebContents(page);
      for (const [from, name] of [[page, 'destroyed'], [page, 'did-start-loading'], [window, 'hide']]) from.once(name, release);
    });
    ipcMain.on('capture:stop', release);
    const typing = new Map(); // window's page -> told whether text is being typed in it
    const control = (window) => typing.set(window.webContents, controlWindow(window, followDaemon, GAME_MODE ? '/api/control?on_screen=true' : '/api/control', GAME_MODE ? () => window.isVisible() : undefined));
    ipcMain.on('typing', (event, on) => typing.get(event.sender)?.(on === true));
    ipcMain.on('daemon:subscribe', (event) => {
      if (last !== undefined) event.sender.send('daemon:state', last);
      if (line !== undefined) event.sender.send('daemon:log', line);
    });
    // the installed app only: a self check or a run from the sources does not enter itself into the user's session
    if (app.isPackaged && !SMOKE && !GAME_MODE) {
      try {
        options.init();
      } catch (error) {
        log('warn', `the autostart could not be set: ${error.message}`);
      }
    }
    const inTray = !GAME_MODE && options.read().tray; // game mode has no tray
    if (inTray && !SMOKE) placeTray(true);
    // started by the desktop session: it waits in the tray, if there is one
    win = createWindow({ hidden: GAME_MODE || (inTray && process.argv.includes(AUTOSTART)) });
    if (GAME_MODE) {
      showAsOverlay(win);
      // the picture of this time is not to be seen the next time
      win.on('hide', () => void setBackdrop(win, null).catch(() => {}));
      win.once('ready-to-show', showWindow);
      // the plugin writes this file when one of Steam's menus opens: the app makes way for it
      const folder = process.env.XDG_RUNTIME_DIR;
      if (folder) fs.watch(folder, (_event, name) => { if (name === 'hix-yield' && !win.isDestroyed()) win.hide(); });
    }
    // while the window is up (not in the tray) a second stream says so to the daemon, which locks the web screens meanwhile
    let leave = null;
    const tellPresence = (window) => {
      const there = () => { leave ??= followDaemon(() => {}, { screen: true }); };
      const gone = () => { leave?.(); leave = null; };
      window.on('show', there);
      window.on('hide', gone);
      window.on('closed', gone);
      if (window.isVisible()) there();
    };
    tellPresence(win);
    control(win);
    // closed (the header's button, Alt+F4, the task bar) it goes into the tray, in game mode out of sight, and keeps running;
    // quitting really quits
    let quitting = false;
    app.on('before-quit', () => { quitting = true; });
    win.on('close', (event) => {
      if (!(tray || GAME_MODE) || quitting) return;
      event.preventDefault();
      win.hide();
    });
    app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) { win = createWindow(); tellPresence(win); control(win); } });
  });
  app.on('window-all-closed', () => app.quit());
}
