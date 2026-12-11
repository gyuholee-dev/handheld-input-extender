// SPDX-License-Identifier: GPL-3.0-only
// Rectangles on the screen, in fractions of its width and height. Regions never overlap (they may share an edge).

export interface Rect { x: number; y: number; w: number; h: number }

const EPS = 1e-6;
export const MIN_SIZE = 0.03;
/** The screen is 16:10; a grid step is this many columns across, with square cells. */
export const ASPECT = 16 / 10;

export const overlaps = (a: Rect, b: Rect) =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > EPS && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > EPS;

export const free = (rect: Rect, others: Rect[]) => others.every((other) => !overlaps(rect, other));

export const insideScreen = (r: Rect) => r.x >= -EPS && r.y >= -EPS && r.x + r.w <= 1 + EPS && r.y + r.h <= 1 + EPS;

const round = (value: number) => Math.round(value * 1e6) / 1e6;
const clamp = (value: number, low: number, high: number) => Math.min(Math.max(value, low), high);

/** The nearest grid line; columns = 0 means no grid. `vertical` positions use square cells on a 16:10 screen. */
export function snap(value: number, columns: number, vertical = false): number {
  if (!columns) return round(clamp(value, 0, 1));
  const step = vertical ? ASPECT / columns : 1 / columns;
  const line = Math.round(value / step) * step;
  return round(clamp(Math.abs(1 - value) < Math.abs(line - value) ? 1 : line, 0, 1)); // the far edge counts as a line
}

/** The rectangle dragged from one corner to the other, or null when it is too small. */
export function fromDrag(ax: number, ay: number, bx: number, by: number, columns: number): Rect | null {
  const x1 = snap(Math.min(ax, bx), columns), x2 = snap(Math.max(ax, bx), columns);
  const y1 = snap(Math.min(ay, by), columns, true), y2 = snap(Math.max(ay, by), columns, true);
  const rect = { x: x1, y: y1, w: round(x2 - x1), h: round(y2 - y1) };
  return rect.w >= MIN_SIZE && rect.h >= MIN_SIZE ? rect : null;
}

/** Moved by (dx, dy), snapped, kept on the screen. */
export function moved(rect: Rect, dx: number, dy: number, columns: number): Rect {
  const x = clamp(snap(rect.x + dx, columns), 0, 1 - rect.w);
  const y = clamp(snap(rect.y + dy, columns, true), 0, 1 - rect.h);
  return { ...rect, x: round(x), y: round(y) };
}

/** Resized by its lower right corner. */
export function resized(rect: Rect, dx: number, dy: number, columns: number): Rect {
  const right = snap(rect.x + rect.w + dx, columns);
  const bottom = snap(rect.y + rect.h + dy, columns, true);
  return { ...rect, w: round(Math.max(right - rect.x, MIN_SIZE)), h: round(Math.max(bottom - rect.y, MIN_SIZE)) };
}

/** An area cut into columns x rows equal parts, row by row; null when the parts would be too small. */
export function split(area: Rect, columns: number, rows: number): Rect[] | null {
  const w = area.w / columns, h = area.h / rows;
  if (columns < 1 || rows < 1 || w < MIN_SIZE - EPS || h < MIN_SIZE - EPS) return null;
  const parts: Rect[] = [];
  for (let row = 0; row < rows; row++)
    for (let column = 0; column < columns; column++)
      parts.push({ x: round(area.x + column * w), y: round(area.y + row * h), w: round(w), h: round(h) });
  return parts;
}

/** The same rectangle made a circle on the screen (a stick): as wide as it is high in pixels, as large as fits inside it. */
export function circular(rect: Rect): Rect {
  const w = round(Math.min(rect.w, rect.h / ASPECT));
  return { ...rect, w, h: round(w * ASPECT) };
}

/** A free place for a rectangle of this size, looked for from the lower middle up (where thumbs reach); null when there is none. */
export function place(w: number, h: number, others: Rect[]): Rect | null {
  const step = 1 / 32;
  const spots: Rect[] = [];
  for (let y = 1 - h; y >= -EPS; y -= step)
    for (let x = 0; x <= 1 - w + EPS; x += step) spots.push({ x: round(Math.max(x, 0)), y: round(Math.max(y, 0)), w, h });
  return spots.find((spot) => free(spot, others)) ?? null;
}
