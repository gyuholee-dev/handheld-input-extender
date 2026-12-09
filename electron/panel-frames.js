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
