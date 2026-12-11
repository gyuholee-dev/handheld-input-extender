// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { circular, free, fromDrag, insideScreen, moved, overlaps, resized, snap, split, place } from './regions';

describe('regions', () => {
  const box = { x: 0, y: 0, w: 0.5, h: 0.5 };

  it('lets regions share an edge but not overlap', () => {
    expect(overlaps(box, { x: 0.5, y: 0, w: 0.5, h: 0.5 })).toBe(false);
    expect(free({ x: 0.4, y: 0.4, w: 0.2, h: 0.2 }, [box])).toBe(false);
  });

  it('snaps to square cells and to the far edge', () => {
    expect(snap(0.13, 16)).toBe(0.125);
    expect(snap(0.13, 16, true)).toBe(0.1);
    expect(snap(0.99, 16, true)).toBe(1);
    expect(snap(0.1234, 0)).toBe(0.1234);
  });

  it('makes a rectangle from a drag in any direction', () => {
    expect(fromDrag(0.5, 0.5, 0.25, 0.25, 0)).toEqual({ x: 0.25, y: 0.25, w: 0.25, h: 0.25 });
    expect(fromDrag(0.5, 0.5, 0.505, 0.505, 0)).toBeNull();
  });

  it('keeps moved and resized regions on the screen', () => {
    expect(insideScreen(moved(box, 2, 2, 0))).toBe(true);
    expect(insideScreen(resized(box, 2, 2, 16))).toBe(true);
  });

  it('splits an area into equal parts', () => {
    const parts = split({ x: 0, y: 0, w: 1, h: 1 }, 4, 2)!;
    expect(parts).toHaveLength(8);
    expect(parts[5]).toEqual({ x: 0.25, y: 0.5, w: 0.25, h: 0.5 });
    expect(parts.every((a, i) => free(a, parts.filter((_, j) => j !== i)))).toBe(true);
    expect(split(box, 100, 1)).toBeNull();
  });
});

describe('circular', () => {
  it('makes a rectangle a circle on the 16:10 screen, inside the original', () => {
    const rect = circular({ x: 0.1, y: 0.2, w: 0.4, h: 0.4 });
    expect(rect.h).toBeCloseTo(rect.w * 1.6, 5);
    expect(rect.h).toBeLessThanOrEqual(0.4 + 1e-9);
    expect(rect.w).toBeCloseTo(0.25, 5);
  });
});

describe('place', () => {
  it('finds a free place and says when there is none', () => {
    const first = place(0.5, 0.5, [])!;
    expect(first).toEqual({ x: 0, y: 0.5, w: 0.5, h: 0.5 });
    const second = place(0.5, 0.5, [first])!;
    expect(second).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.5 });
    expect(place(0.5, 0.5, [{ x: 0, y: 0, w: 1, h: 1 }])).toBeNull();
  });
});
