// SPDX-License-Identifier: GPL-3.0-only
// Where the tags stand: on a rounded shape around the device, at a distance from its edge. Only numbers, no page.

export interface Placed {
  width: number;
  /** the place along the side it would be at by itself */
  want: number;
  pos: number;
  min?: number;
  max?: number;
  pinned?: boolean;
}
export type Edge = 'left' | 'right' | 'top' | 'bottom';

export const TAG_HEIGHT = 30;            // of a block: its icon with the outline round it
const TAG_SPACE = 8;                     // between the edges of two blocks that are next to each other

// the front and the back are the same shape; the top view is a lower shape: its blocks stand on a shape of their own, in the same way
export const RING = { left: 256, right: 1024, top: 72, bottom: 460, radius: 50 };   // its middle is that of the device (266)
export const TOP_RING = { left: 256, right: 1024, top: 170, bottom: 365, radius: 50 };
export const SCREEN = { left: 420, right: 860 };   // the tags below stand outside these (a little outside the display)

/**
 * Where the tags of one side stand. One tag stands at the place nearest to its part. Tags that would touch form a group,
 * and the group stands so that its middle is the nearest to the middle of the places wanted by its tags: it spreads
 * out from there, and the tag that came first does not keep its place. The tags with a fixed place (pinned) hardly move.
 * No tag leaves its shape. Sets `pos` (the place along the side) of every item.
 */
export function fit<T extends Placed>(group: T[], edge: Edge, ring = RING): void {
  interface Group { items: T[]; offsets: number[]; start: number }
  const across = edge === 'top' || edge === 'bottom';
  const size = (item: T) => (across ? item.width : TAG_HEIGHT);
  const [from, to] = across ? [ring.left + 30, ring.right - 30] : [ring.top + 20, ring.bottom - 20];
  const apart = (first: T, second: T) => (size(first) + size(second)) / 2 + TAG_SPACE;   // the same space between the edges of any two neighbours

  // the offsets of the tags of a group from its first, and where the group stands to be the nearest to what its tags want
  const lay = (one: Group) => {
    const offsets = one.items.reduce<number[]>((list, item, index) => [...list, index ? list[index - 1] + apart(one.items[index - 1], item) : 0], []);
    const weights = one.items.map((item) => (item.pinned ? 1000 : 1));
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    one.offsets = offsets;
    one.start = one.items.reduce((sum, item, index) => sum + weights[index] * (item.want - offsets[index]), 0) / total;
    const span = offsets.at(-1)!;
    if (span <= to - from) one.start = Math.min(Math.max(one.start, from), to - span);
    // the places a tag may not leave (its leader must not run over the screen)
    const high = Math.min(...one.items.map((item, index) => (item.max ?? Infinity) - offsets[index]));
    const low = Math.max(...one.items.map((item, index) => (item.min ?? -Infinity) - offsets[index]));
    one.start = Math.max(Math.min(one.start, high), Math.min(low, high));
  };

  const items = group.slice().sort((first, second) => first.want - second.want);
  const groups: Group[] = items.map((item) => ({ items: [item], offsets: [], start: 0 }));
  groups.forEach(lay);
  // groups that would touch are made one
  for (let again = true; again;) {
    again = false;
    for (let index = 1; index < groups.length; index += 1) {
      const before = groups[index - 1];
      const after = groups[index];
      if (before.start + before.offsets.at(-1)! + apart(before.items.at(-1)!, after.items[0]) > after.start + 0.01) {
        const merged: Group = { items: [...before.items, ...after.items], offsets: [], start: 0 };
        lay(merged);
        groups.splice(index - 1, 2, merged);
        again = true;
        break;
      }
    }
  }
  for (const one of groups) one.items.forEach((item, index) => { item.pos = one.start + one.offsets[index]; });
}

/** the point of a shape where a tag stands, at a place along that side of it */
export function onShape(item: Placed, edge: Edge, ring = RING): { x: number; y: number } {
  const [lower, upper] = edge === 'top' || edge === 'bottom' ? [ring.left, ring.right] : [ring.top, ring.bottom];
  const past = Math.max(lower + ring.radius - item.pos, item.pos - (upper - ring.radius), 0);
  const bent = ring.radius - Math.sqrt(ring.radius ** 2 - Math.min(past, ring.radius) ** 2);
  return {
    top: { x: item.pos, y: ring.top + bent }, bottom: { x: item.pos, y: ring.bottom - bent },
    left: { x: ring.left + bent, y: item.pos }, right: { x: ring.right - bent, y: item.pos },
  }[edge];
}
