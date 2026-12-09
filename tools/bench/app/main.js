// SPDX-License-Identifier: GPL-3.0-only
// The renderer of the benchmark: bench.html drawn offscreen by Chromium, every frame written to a file for hix-panel, and a line
// on stdout for each (the orchestrator, bench.py, turns them into numbers). Commands on stdin: "mark <n>", "quit".
//   --mode=cpu|gpu   software or GPU rendering      --shapes=N     how much there is to draw      --fps=N   the frame rate limit
//   --dir=<folder>   where the frames go (three files take turns)
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const arg = (name, fallback) => { const found = process.argv.find((a) => a.startsWith(`--${name}=`)); return found ? found.slice(name.length + 3) : fallback; };
const mode = arg('mode', 'cpu'), shapes = arg('shapes', '400'), fps = Number(arg('fps', '60')), dir = arg('dir', '/run/hixbench');
const WIDTH = 1920, HEIGHT = 1200, MARKER_X = 40, MARKER_Y = HEIGHT - 40;

if (mode === 'cpu') app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');

const now = () => process.hrtime.bigint();
const out = (line) => process.stdout.write(line + '\n');

app.whenReady().then(() => {
  const files = [0, 1, 2].map((i) => fs.openSync(path.join(dir, `frame${i}.raw`), 'w'));
  const win = new BrowserWindow({ width: WIDTH, height: HEIGHT, show: false, useContentSize: true, webPreferences: { offscreen: true, backgroundThrottling: false } });
  win.webContents.setFrameRate(fps);
  let index = 0, wrongSize = 0;
  win.webContents.on('did-fail-load', (e, code, text) => out(`FAILED ${code} ${text}`));
  win.webContents.on('paint', (event, dirty, image) => {
    const size = image.getSize();
    if (size.width !== WIDTH || size.height !== HEIGHT) { if (!wrongSize++) out(`SIZE ${size.width}x${size.height}`); return; }
    const bitmap = image.toBitmap();
    const slot = index % 3;
    fs.writeSync(files[slot], bitmap, 0, bitmap.length, 0);
    const at = (MARKER_Y * WIDTH + MARKER_X) * 4;
    const code = bitmap[at + 2] | (bitmap[at + 1] << 8);
    const marker = bitmap[at] === 255 && code > 0 && code <= 60000 ? code : -1;     // BGRA: blue at full is the sign; a white page is not a marker
    out(`F ${index} ${slot} ${now()} ${marker} ${dirty.width * dirty.height}`);
    index++;
  });
  win.webContents.on('did-finish-load', () => out(`READY ${mode} ${JSON.stringify(win.getContentSize())}`));
  win.loadURL(`file://${path.join(__dirname, 'bench.html')}?shapes=${shapes}&mode=${mode}`);

  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    const [command, value] = line.trim().split(' ');
    if (command === 'mark') win.webContents.executeJavaScript(`mark(${Number(value)})`);
    if (command === 'quit') app.quit();
  }).on('close', () => app.quit());
});
