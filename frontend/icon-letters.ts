// SPDX-License-Identifier: GPL-3.0-only
// The letters of the icons are written as text in Noto Sans (src/assets/noto-sans). What the screen is built from has them as
// shapes instead: an icon imported with `?raw` comes with its <text> turned into <path>, so it looks the same everywhere and the
// font is not shipped. (`?raw&text` gives the file as it is: the development list of the icons shows both.)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { create, type Font } from 'fontkit';
import type { Plugin } from 'vite';

const FONT = fileURLToPath(new URL('src/assets/noto-sans/noto-sans-latin-wght-normal.woff2', import.meta.url));
// how far under `y` the baseline is, in sizes of the font, for dominant-baseline="central" (as the browser places the text)
const CENTRAL = 0.357;

const attribute = (attributes: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(attributes)?.[1];

function lettersToShapes(svg: string, font: Font): string {
  const shaped = svg.replace(/<text([^>]*)>([^<]*)<\/text>/g, (_all, attributes: string, letters: string) => {
    const [x, y, size, weight] = ['x', 'y', 'font-size', 'font-weight'].map((name) => Number(attribute(attributes, name)));
    const run = font.getVariation({ wght: weight! }).layout(letters);
    const unit = size! / font.unitsPerEm;
    const shifts = (attribute(attributes, 'dx') ?? '').split(' ').map(Number);   // the spacing of the letters, one for each
    const width = run.advanceWidth * unit + shifts.reduce((sum, shift) => sum + shift, 0);
    let at = x! - width / 2;                                             // text-anchor="middle"
    const baseline = y! + CENTRAL * size!;
    const d = run.glyphs.map((glyph, n) => {
      at += shifts[n] ?? 0;
      const path = glyph.path.scale(unit, -unit).translate(at + run.positions[n]!.xOffset * unit, baseline);
      at += run.positions[n]!.xAdvance * unit;
      return path.toSVG();
    }).join('');
    const kept = attributes.replace(/\s(x|y|dx|font-size|font-weight|text-anchor|dominant-baseline)="[^"]*"/g, '');
    return `<path d="${d}"${kept}/>`;
  });
  return shaped.replace(/\sfont-family="[^"]*"/, '');
}

export function iconLetters(): Plugin {
  let font: Font;
  return {
    name: 'icon-letters',
    enforce: 'pre',
    load(id) {
      const [file, query] = id.split('?');
      if (query !== 'raw' || !/\/assets\/icons[^/]*\/[^/]+\.svg$/.test(file!)) return null;
      this.addWatchFile(file!);
      font ??= create(readFileSync(FONT)) as Font;
      return `export default ${JSON.stringify(lettersToShapes(readFileSync(file!, 'utf8'), font))};`;
    },
  };
}
