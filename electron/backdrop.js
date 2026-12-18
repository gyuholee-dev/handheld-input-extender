// SPDX-License-Identifier: GPL-3.0-only
// The picture of what is behind the app in game mode, taken just before its window is shown: what gamescope draws then is the
// screen the app is opened over (over a game Steam's menus are a layer of their own, which the picture leaves out; on a screen
// of Steam's own the menu the app was opened from has closed by then).
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { nativeImage, screen } from 'electron';

// as raw NV12: gamescope writes it at once, where packing a PNG of the screen takes it 0.6s
const NAME = 'hix-backdrop.nv12.bin';
const GIVE_UP_MS = 2000; // the picture is left out rather than waited for longer
const SMALLER = 8;       // it is only ever seen heavily blurred
const RADIUS = 16;       // of the blur, in dots of the small picture: 64px of the page (a dot of it is 4px)

/** One pass of a box blur over every line of `dots`: `count` lines of `length` dots, `step` bytes apart, the lines `next`
 *  bytes apart. Past an end the dot at the end is taken again, so nothing from outside comes in. */
function smooth(dots, length, count, step, next) {
  const line = new Uint8Array(length);
  for (let n = 0; n < count; n++) {
    for (let channel = 0; channel < 3; channel++) {
      const first = n * next + channel;
      for (let i = 0; i < length; i++) line[i] = dots[first + i * step];
      const at = (i) => line[Math.max(0, Math.min(length - 1, i))];
      let sum = 0;
      for (let i = -RADIUS; i <= RADIUS; i++) sum += at(i);
      for (let i = 0; i < length; i++) {
        dots[first + i * step] = sum / (2 * RADIUS + 1);
        sum += at(i + RADIUS + 1) - at(i - RADIUS);
      }
    }
  }
}

/** A small, blurred and wholly opaque picture of the raw one: luma in rows of `stride` bytes, below it the colours, two to every four dots (BT.709). */
function shrink(raw, width, height, stride) {
  const w = Math.floor(width / SMALLER);
  const h = Math.floor(height / SMALLER);
  const dots = Buffer.alloc(w * h * 4); // blue, green, red, alpha
  for (let row = 0; row < h; row++) {
    for (let column = 0; column < w; column++) {
      let y = 0, u = 0, v = 0;
      for (let j = 1; j < SMALLER; j += 2) {
        for (let i = 1; i < SMALLER; i += 2) {
          const x = column * SMALLER + i;
          const line = row * SMALLER + j;
          const colour = stride * height + (line >> 1) * stride + (x & ~1);
          y += raw[line * stride + x];
          u += raw[colour];
          v += raw[colour + 1];
        }
      }
      const count = (SMALLER / 2) ** 2;
      const light = 1.164 * (y / count - 16);
      const blue = u / count - 128;
      const red = v / count - 128;
      const at = (row * w + column) * 4;
      const clamp = (value) => Math.max(0, Math.min(255, value));
      dots[at] = clamp(light + 2.112 * blue);
      dots[at + 1] = clamp(light - 0.213 * blue - 0.533 * red);
      dots[at + 2] = clamp(light + 1.793 * red);
      dots[at + 3] = 255;
    }
  }
  for (let pass = 0; pass < 3; pass++) { // three of them come close to a gaussian blur
    smooth(dots, w, h, 4, w * 4);
    smooth(dots, h, w, w * 4, 4);
  }
  return nativeImage.createFromBitmap(dots, { width: w, height: h });
}

/** Has gamescope write the screen and resolves with a small picture of it, or with null. */
function takePicture(folder) {
  const file = path.join(folder, NAME);
  fs.rmSync(file, { force: true });
  const display = screen.getPrimaryDisplay();
  const width = Math.round(display.size.width * display.scaleFactor);
  const height = Math.round(display.size.height * display.scaleFactor);
  const stride = Math.ceil(width / 256) * 256; // gamescope's rows are filled up to a multiple of this
  const whole = stride * height * 1.5;
  return new Promise((resolve) => {
    const done = (picture) => {
      watcher.close();
      clearTimeout(timer);
      resolve(picture);
    };
    // gamescope writes the file after its caller has gone on: the folder says when the whole of it is there
    let taken = false;
    const watcher = fs.watch(folder, (_event, changed) => {
      if (taken || changed !== NAME) return;
      let raw;
      try {
        if (fs.statSync(file).size < whole) return;
        raw = fs.readFileSync(file);
      } catch {
        return;
      }
      taken = true;
      done(shrink(raw, width, height, stride));
    });
    const timer = setTimeout(() => done(null), GIVE_UP_MS);
    execFile('gamescopectl', ['screenshot', file, '1'], // 1: the base layer alone, without this app's
      { env: { ...process.env, LD_PRELOAD: '', LD_LIBRARY_PATH: '', GAMESCOPE_WAYLAND_DISPLAY: 'gamescope-0' } },
      (error) => { if (error) done(null); });
  });
}

/** Puts the picture of the screen as it is now behind the page of the window; takes away the one there when none is
 *  `wanted`. Resolves with whether there is a picture now. */
export async function updateBackdrop(win, wanted, folder = process.env.XDG_RUNTIME_DIR) {
  const picture = wanted && folder ? await takePicture(folder) : null;
  if (win.isDestroyed()) return false;
  const data = JSON.stringify(picture ? picture.toDataURL() : '');
  // answered once the picture is decoded, so that the window does not appear before it
  await win.webContents.executeJavaScript(`new Promise((ready) => {
    const image = new Image();
    image.src = ${data};
    const done = () => { postMessage({ backdrop: ${data} }, '*'); ready(); };
    if (image.getAttribute('src')) image.decode().finally(done);
    else done();
  })`);
  return !!picture;
}
