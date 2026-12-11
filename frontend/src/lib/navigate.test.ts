// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { nearest, type Box } from './navigate';

const box = (left: number, top: number, width = 100, height = 40): Box => ({ left, top, right: left + width, bottom: top + height });

describe('nearest', () => {
  const from = box(0, 100);

  it('takes the next one in line before one that is closer but aside', () => {
    expect(nearest(from, [box(150, 150), box(0, 200)], 'ArrowDown')).toBe(1);
    expect(nearest(from, [box(0, 200), box(300, 100)], 'ArrowRight')).toBe(1);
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
