// SPDX-License-Identifier: GPL-3.0-only
// The tags of what was changed: a block of the icons of what an input sends, with a leader to the input. Here, which are
// wanted and where each stands; tag-draw.ts draws them.
import { dpadWay, isDPad, isRear, isTop, look, shape, stickPart } from './catalog';
import { part } from './dom';
import { CENTRE_X, frontMiddle, middle, mirror, shapeCentre, type Point } from './geometry';
import { state } from './state';
import { measure, showTags, type Face, type Item, type Wanted } from './tag-draw';
import { SCREEN, TOP_RING, fit, onShape, type Edge } from './tag-layout';

const TAG_BESIDE = 30;                   // from a bumper's tag to the trigger's, beside it
const AROUND: Record<'up' | 'down' | 'left' | 'right', [number, number]> = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };   // a stick direction, as the way it points on the drawing
const DPAD_ARROW = 18.7;                // from the middle of the d-pad to the middle of the triangle of a direction (screen.html)
const STICK_HOLE = 20;                   // from the middle of a stick to the part of its hole for a direction
const FRONT_MIDDLE_Y = 261;              // the buttons above it have their tags above the device, those below it below

// the side buttons are on the edge of the device: their blocks are on the back view, at the same place mirrored
const SIDE = ['LeftStickTouch', 'RightStickTouch'];
const ON_TOP_OR_BOTTOM = ['LeftTrigger', 'RightTrigger', 'LeftBumper', 'RightBumper', 'Select', 'Start', 'Guide', 'QuickAccess', 'QuickAccess2', 'Keyboard'];
// by the rules, seen from the left hand: Legion L is on the left and View on the right (the outer button of the pair on the left, the inner on the right);
// below, the same with the pair Page (outer) and Desktop (inner); seen from the right hand, the other way round
const LEAN: Record<string, number> = { Guide: -1, Select: 1, QuickAccess: 1, Start: -1, QuickAccess2: -1, Keyboard: 1 };
const PAIRS = [['Guide', 'Select'], ['Start', 'QuickAccess'], ['QuickAccess2', 'Keyboard']];
const PARTNER: Record<string, string> = Object.fromEntries(PAIRS.flatMap(([first, second]) => [[first, second], [second, first]]));

const isStickClick = (name?: string) => name === 'LeftStick' || name === 'RightStick';

/** what a tag holds for what is sent: its icons (the mark of "unassigned" for nothing), or else its name in words */
function contents(target: Parameters<typeof look>[0]): { icons: string[]; text: string } {
  const sent = look(target);
  if (sent.icons.length) return { icons: sent.icons, text: '' };
  return sent.label === look('NONE').label ? { icons: ['unassigned'], text: '' } : { icons: [], text: sent.label };
}

/** every block that is wanted: what the profile maps, on the face of the device where the input is */
function wanted(): Item[] {
  const items: Item[] = [];
  // where it stands is set by the layout below
  const add = (item: Wanted) => items.push({ ...item, ...measure(item), want: 0, pos: 0, at: { x: 0, y: 0 } });
  const sideOf = (from: Point): Edge => (from.x < CENTRE_X ? 'left' : 'right');
  for (const [input, output] of Object.entries(state.mapped)) {
    const shown = contents(output);
    if (isRear(input)) {
      // the paddles are on the back view
      const from = middle(input);
      add({ face: 'back', from, edge: sideOf(from), ...shown, name: input, edgeStart: true, element: part(input)! });
    } else if (SIDE.includes(input)) {
      // seen from the back, the edge of the device is at the mirrored place
      const centre = middle(input);
      const from = { x: mirror(centre.x), y: centre.y };
      add({ face: 'back', from, edge: sideOf(from), ...shown, name: input });
    } else if (isTop(input)) {
      // the triggers and bumpers are on the top view
      add({ face: 'top', from: shapeCentre(input), edge: 'top', ...shown, name: input, edgeStart: true, element: shape(input) });
    } else if (isDPad(input)) {
      // the leader of a direction of the d-pad points at the triangle drawn on it
      const centre = middle('DPad');
      const [x, y] = AROUND[dpadWay(input)];
      const from = { x: centre.x + x * DPAD_ARROW, y: centre.y + y * DPAD_ARROW };
      add({ face: 'front', from, edge: sideOf(centre), ...shown, name: input });
    } else {
      const from = frontMiddle(input);
      const edge = ON_TOP_OR_BOTTOM.includes(input) ? (from.y < FRONT_MIDDLE_Y ? 'top' : 'bottom') : sideOf(from);
      // the leader of a stick's click points at the middle of the stick, the others at the edge of their input
      add({ face: 'front', from, edge, ...shown, name: input, edgeStart: !isStickClick(input) });
    }
  }
  for (const [key, target] of Object.entries(state.directions)) {
    const [stick, direction] = key.split(':');
    const centre = middle(stickPart(stick));
    const [x, y] = AROUND[direction as keyof typeof AROUND];
    const from = { x: centre.x + x * STICK_HOLE, y: centre.y + y * STICK_HOLE };   // the part of the hole for that direction
    add({ face: 'front', from, edge: sideOf(centre), ...contents(target), key });
  }
  return items;
}

/** the rows above and below the device */
function layRows(front: Item[]): void {
  for (const edge of ['top', 'bottom'] as const) {
    const row = front.filter((item) => item.edge === edge);
    row.forEach((item) => { item.want = item.from.x; });
    // only when the other of the pair has a tag too: a tag with no neighbour stands at the nearest place, right in front of its button
    for (const item of row) if (item.name! in LEAN && row.some((other) => other.name === PARTNER[item.name!])) item.want += LEAN[item.name!] * 20;
    // the leaders of the tags below do not run over the screen: the tags of the left stay on the left of it and those of the right on its right
    if (edge === 'bottom') for (const item of row) { if (item.from.x < CENTRE_X) item.max = SCREEN.left; else item.min = SCREEN.right; }
    fit(row, edge);
    for (const [left, right] of PAIRS) {
      const first = row.find((item) => item.name === left);
      const second = row.find((item) => item.name === right);
      if (first && second && first.pos > second.pos) [first.pos, second.pos] = [second.pos, first.pos];
    }
    for (const item of row) item.at = onShape(item, edge);
  }
}

/** the columns at both sides, of the front and of the back (the paddles), on the same kind of shape */
function layColumns(items: Item[], face: Face): void {
  for (const edge of ['left', 'right'] as const) {
    const column = items.filter((item) => item.face === face && item.edge === edge);
    // a stick's click comes after its four directions, though it starts at the middle of the stick
    column.forEach((item) => { item.want = item.from.y + (isStickClick(item.name) ? STICK_HOLE + 1 : 0); });
    fit(column, edge);
    for (const item of column) item.at = onShape(item, edge);
  }
}

/** the top: the triggers and bumpers are in a row above; by the rules a bumper's block is right above the bumper and a trigger's beside it, on the side of the outer edge */
function layTop(items: Item[]): void {
  const row = items.filter((item) => item.face === 'top');
  for (const item of row) {
    item.pinned = true;
    // a volume key's block is right above its key
    if (item.name!.startsWith('Volume')) { item.want = item.from.x; continue; }
    const side = item.name!.startsWith('Left') ? 'Left' : 'Right';
    const bumper = row.find((other) => other.name === `${side}Bumper`)?.from.x ?? shapeCentre(`${side}Bumper`).x;
    item.want = item.name!.includes('Bumper') ? bumper : bumper + (side === 'Left' ? -1 : 1) * (TAG_BESIDE + item.width / 2);
  }
  fit(row, 'top', TOP_RING);
  for (const item of row) item.at = onShape(item, 'top', TOP_RING);
}

export function drawTags(): void {
  const items = wanted();
  layRows(items.filter((item) => item.face === 'front'));
  layColumns(items, 'front');
  layColumns(items, 'back');
  layTop(items);
  showTags(items);
}
