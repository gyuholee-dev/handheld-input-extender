// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { DOTS, drift, DRIFT_STEP_MS, EMPTY, labelSize, look, Visibility, type Feed } from './model';

const feed = (extra: Partial<Feed>): Feed => ({ ...EMPTY, regions: [], ...extra });

describe('visibility', () => {
  it('shows everything in always mode', () => {
    const v = new Visibility();
    v.update(feed({ mode: 'always' }), 0);
    expect(v.shown('a', 0)).toBe(true);
    expect(v.nextChange(0)).toBeNull();
  });

  it('shows a region in touch mode while it is pressed and for the delay after it was let go', () => {
    const v = new Visibility();
    v.update(feed({ mode: 'touch', hide_delay_ms: 300, pressed: ['a'] }), 0);
    expect(v.shown('a', 100)).toBe(true);
    expect(v.isPressed('a')).toBe(true);
    expect(v.shown('b', 100)).toBe(false);
    v.update(feed({ mode: 'touch', hide_delay_ms: 300, pressed: [] }), 1000);
    expect(v.shown('a', 1200)).toBe(true);
    expect(v.nextChange(1200)).toBe(100);
    expect(v.shown('a', 1300)).toBe(false);
    expect(v.nextChange(1300)).toBeNull();
  });

  it('shows it again at once when it is pressed again', () => {
    const v = new Visibility();
    v.update(feed({ mode: 'touch', hide_delay_ms: 300, pressed: ['a'] }), 0);
    v.update(feed({ mode: 'touch', hide_delay_ms: 300, pressed: [] }), 100);
    v.update(feed({ mode: 'touch', hide_delay_ms: 300, pressed: ['a'] }), 150);
    expect(v.nextChange(200)).toBeNull();
    expect(v.shown('a', 5000)).toBe(true);
  });
});

describe('look', () => {
  it('makes the fills and the edge of the overlay from the colour and the opacity', () => {
    const l = look('#000000', 0.4);
    expect(l.rgb).toBe('0 0 0');
    expect(l.light).toBe('179 179 179');
    expect(l.fill).toBe(0.4);
    expect(l.fillOn).toBeCloseTo(0.7);
    expect(l.edge).toBeCloseTo(0.7);
    expect(look('#ffffff', 1).fillOn).toBe(1);
  });

  it('fits a label to the height of its region', () => {
    expect(labelSize(40)).toBe(14);
    expect(labelSize(400)).toBe(40);
    expect(labelSize(100)).toBe(25);
  });
});

describe('drift', () => {
  it('moves every dot and keeps it on the screen', () => {
    for (const dot of DOTS) {
      for (let ms = 0; ms < 150_000; ms += 1000) {
        const [x, y] = drift(dot, ms);
        const [nx, ny] = drift(dot, ms + DRIFT_STEP_MS);
        expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
        expect(Math.max(x, y)).toBeLessThanOrEqual(1);
        expect(Math.abs(nx - x) + Math.abs(ny - y)).toBeGreaterThan(0);
      }
    }
  });
});
