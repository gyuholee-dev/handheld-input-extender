// SPDX-License-Identifier: GPL-3.0-only
// Where the parts are on the drawing (its own coordinates: 1280 wide).
import { part } from './dom';
import { shape } from './catalog';

export interface Point { x: number; y: number }

export const DRAWING_WIDTH = 1280;
export const CENTRE_X = DRAWING_WIDTH / 2;
/** the back view is the front mirrored */
export const mirror = (x: number) => DRAWING_WIDTH - x;

const centreOf = (element: SVGGraphicsElement): Point => {
  const box = element.getBBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

export const middle = (name: string) => centreOf(part(name)!);

/** where an input is on the front: a trigger's hotspot is on the back, so its dotted outline (mirrored on the front) is used */
export function frontMiddle(name: string): Point {
  const ghost = document.querySelector<SVGGraphicsElement>(`[data-ghost="${name}"]`);
  if (!ghost) return middle(name);
  const { x, y } = centreOf(ghost);
  return { x: ghost.hasAttribute('transform') ? mirror(x) : x, y };
}

/** where a part of the top view is */
export const shapeCentre = (name: string) => centreOf(shape(name));

/** the point of a part's edge that a leader towards `target` starts from: walk from the middle of the part towards the target until the part ends */
export function edgeToward(name: string, centre: Point, target: Point, own?: SVGGeometryElement): Point {
  const ghost = own ? null : document.querySelector<SVGGeometryElement>(`[data-ghost="${name}"]`);
  const element = own ?? ghost ?? part(name)!;
  const mirrored = element.hasAttribute('transform');
  const length = Math.hypot(target.x - centre.x, target.y - centre.y) || 1;
  const step = { x: (target.x - centre.x) / length, y: (target.y - centre.y) / length };
  let last = centre;
  for (let walked = 0; walked < length; walked += 0.5) {
    const point = { x: centre.x + step.x * walked, y: centre.y + step.y * walked };
    if (!element.isPointInFill(new DOMPoint(mirrored ? mirror(point.x) : point.x, point.y))) break;
    last = point;
  }
  return last;
}
