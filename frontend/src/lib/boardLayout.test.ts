// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { boardLayout } from './boardLayout';

const TABS = 42;
// width and height of the main: from under the header to the footer, the tab bar lying over its top
const sizes: [number, number][] = [[960, 506], [1024, 556], [1100, 706], [1280, 706], [960, 856], [1920, 1106]];
/** as on a screen: the header and the footer take 94 of the window's height */
const at = (width: number, height: number) => boardLayout(width, height, TABS, height + 94 >= 640);

describe('boardLayout', () => {
  it('keeps the blocks near full size and everything in its place', () => {
    for (const [width, height] of sizes) {
      const layout = at(width, height);
      expect(layout.unit).toBeGreaterThanOrEqual(1);
      const size = layout.head + 72 * layout.unit + layout.inner;
      expect(layout.rows[0]!).toBeGreaterThanOrEqual((layout.named ? 5 : 25) - 1e-6);
      expect(layout.rows[1]! - layout.rows[0]!).toBeGreaterThanOrEqual(size - 1e-6);
      expect(layout.rows[4]! + size).toBeLessThanOrEqual(height - 15 + 1e-6);
      // the picture stays below the tab bar, and between the two columns
      expect(layout.pictureTop + 34 * layout.device).toBeGreaterThanOrEqual(TABS);
      expect(layout.pictureLeft + 310 * layout.device).toBeGreaterThan(layout.edge + layout.block);
    }
  });

  it('centres the columns in the whole height', () => {
    const layout = at(1280, 706);
    const size = layout.head + 72 * layout.unit + layout.inner;
    expect(layout.rows[0]!).toBeCloseTo(706 - layout.rows[4]! - size);
  });

  it('narrows the blocks and the picture in a narrow window', () => {
    expect(at(1280, 706).block).toBe(184);
    expect(at(960, 561).block).toBe(176);
    expect(at(1280, 706).device * 660).toBeCloseTo(3 * 184 + 16);
  });
});
