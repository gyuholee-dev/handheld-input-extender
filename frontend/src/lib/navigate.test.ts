// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { entry, nearest, type Box } from './navigate';

const box = (left: number, top: number, width = 100, height = 40): Box => ({ left, top, right: left + width, bottom: top + height });

describe('nearest', () => {
  const from = box(0, 100);

  it('takes the next one in line before one that is closer but aside', () => {
    expect(nearest(from, [box(150, 150), box(0, 200)], 'ArrowDown')).toBe(1);
    expect(nearest(from, [box(0, 200), box(300, 100)], 'ArrowRight')).toBe(1);
  });

  it('stays in the row going left or right, however far the next one is', () => {
    const profile = box(80, 10, 224, 36), settings = box(1150, 10, 110, 36), tab = box(330, 70, 80, 40);
    expect(nearest(profile, [tab, settings], 'ArrowRight')).toBe(1);
    expect(nearest(settings, [box(900, 70, 80, 40), profile], 'ArrowLeft')).toBe(1);
  });

  it('does not go up or down with left and right', () => {
    expect(nearest(from, [box(150, 141), box(150, 50)], 'ArrowRight')).toBe(-1);
    expect(nearest(box(300, 10), [box(100, 70)], 'ArrowLeft')).toBe(-1);
  });

  it('does not count what is far off to a side', () => {
    expect(nearest(from, [box(40, 500)], 'ArrowRight')).toBe(-1);
  });

  it('only goes the way that was asked', () => {
    expect(nearest(from, [box(0, 0), box(0, 200)], 'ArrowUp')).toBe(0);
    expect(nearest(from, [box(0, 200)], 'ArrowUp')).toBe(-1);
    expect(nearest(from, [], 'ArrowLeft')).toBe(-1);
  });
});

describe('entry', () => {
  const at = (left: number, top: number): Box => ({ left, top, right: left + 40, bottom: top + 40 });
  it('takes the first row from that side, then the one the least to a side', () => {
    const boxes = [at(0, 100), at(600, 102), at(580, 300)];
    expect(entry(at(590, 0), boxes, 'ArrowDown')).toBe(1);
    expect(entry(at(0, 500), boxes, 'ArrowUp')).toBe(2);
    expect(entry(at(0, 0), [], 'ArrowDown')).toBe(-1);
  });
});
