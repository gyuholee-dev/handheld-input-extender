// SPDX-License-Identifier: GPL-3.0-only
// The parts of the panel mode that do not need Electron: its arguments, and where the frames go.
import fs from 'node:fs';
import path from 'node:path';

/** --url=<page> --size=<width>x<height> --fps=<limit> --dir=<folder for the frames> */
export function parseArguments(argv) {
  const value = (name, fallback) => argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback;
  const [width, height] = value('size', '1920x1200').split('x').map(Number);
  return { url: value('url'), width, height, fps: Number(value('fps', '30')), dir: value('dir') };
}

/** What Input.dispatchTouchEvent (the debugger protocol) is told when the fingers on the page become these. Each is
 * [finger, x, y] with x and y as shares of the page. `before` is the list of the last time. Returns the events in order. */
export function touchEvents(before, now, width, height) {
  const point = ([id, x, y]) => ({ id, x: Math.round(x * width), y: Math.round(y * height) });
  const has = (list, finger) => list.some((other) => other[0] === finger[0]);
  // each finger that left is ended on its own: a touchEnd that names a point lets go of that one only (seen in Electron)
  const events = before.filter((f) => !has(now, f)).map((f) => ({ type: 'touchEnd', touchPoints: [point(f)] }));
  if (!now.length) return events;
  const came = now.some((f) => !has(before, f));
  const moved = now.some((f) => before.some((g) => g[0] === f[0] && (g[1] !== f[1] || g[2] !== f[2])));
  if (came || moved) events.push({ type: came ? 'touchStart' : 'touchMove', touchPoints: now.map(point) });
  return events;
}

/** The file frame.raw is the whole picture, as large as the screen (black at first). What a paint changed is written into it
 * at its place, and `F x y width height` is said on the output: the panel copies only that. Writing while the panel reads can
 * show a mix of two frames for the one frame in which it happens; the next word about that area puts it right. A frame of
 * another size is not passed on: the panel takes only its own. */
export function createFrameSink({ dir, width, height, say }) {
  const file = fs.openSync(path.join(dir, 'frame.raw'), 'w');
  fs.ftruncateSync(file, width * height * 4);
  let wrongSizes = 0;
  return {
    paint(image, dirty = { x: 0, y: 0, width, height }) {
      const size = image.getSize();
      if (!size.width || !size.height) return; // an empty frame has nothing to show
      if (size.width !== width || size.height !== height) {
        if (!wrongSizes++) say(`SIZE ${size.width}x${size.height}`);
        return;
      }
      const x = Math.max(0, dirty.x);
      const y = Math.max(0, dirty.y);
      const w = Math.min(width, dirty.x + dirty.width) - x;
      const h = Math.min(height, dirty.y + dirty.height) - y;
      if (w <= 0 || h <= 0) return;
      const part = w === width && h === height ? image : image.crop({ x, y, width: w, height: h });
      const bitmap = part.toBitmap(); // BGRA: what hix-panel takes as XRGB
      if (w === width) fs.writeSync(file, bitmap, 0, bitmap.length, y * width * 4);
      else for (let row = 0; row < h; row++) fs.writeSync(file, bitmap, row * w * 4, w * 4, ((y + row) * width + x) * 4);
      say(`F ${x} ${y} ${w} ${h}`);
    },
    close() {
      fs.closeSync(file);
    },
  };
}
