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

/** Every frame is written whole to one of a few files that take turns (the panel reads the newest while the next is made), and
 * `F <file number>` is said on the output for it. A frame of another size is not passed on: the panel takes only its own. */
export function createFrameSink({ dir, width, height, say, slots = 3 }) {
  const files = Array.from({ length: slots }, (_, i) => fs.openSync(path.join(dir, `frame${i}.raw`), 'w'));
  let index = 0;
  let wrongSizes = 0;
  return {
    paint(image) {
      const size = image.getSize();
      if (size.width !== width || size.height !== height) {
        if (!wrongSizes++) say(`SIZE ${size.width}x${size.height}`);
        return;
      }
      const bitmap = image.toBitmap(); // BGRA: what hix-panel takes as XRGB
      const slot = index++ % slots;
      fs.writeSync(files[slot], bitmap, 0, bitmap.length, 0);
      say(`F ${slot}`);
    },
    close() {
      for (const file of files) fs.closeSync(file);
    },
  };
}
