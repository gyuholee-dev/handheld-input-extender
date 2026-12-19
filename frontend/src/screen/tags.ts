// SPDX-License-Identifier: GPL-3.0-only
// The tags of what was changed: a block of the icons of what an input sends, with a leader to the input.
import { isDPad, isRear, isTop, look, shape } from './catalog';
import { point, showOn } from './hits';
import { addOutline } from './icon-outline';
import { $, iconSource, part } from './dom';
import { CENTRE_X, edgeToward, frontMiddle, middle, mirror, shapeCentre, type Point } from './geometry';
import { state } from './state';
import { SCREEN, TAG_HEIGHT, TOP_RING, fit, onShape, type Edge, type Placed } from './tag-layout';

type Face = 'front' | 'back' | 'top';
/** a tag that is wanted: whose it is, where it starts and what is in it */
interface Wanted {
  face: Face;
  from: Point;
  edge?: Edge;
  icons: string[];
  text: string;
  name?: string;
  key?: string;
  edgeStart?: boolean;
  element?: SVGGeometryElement;
  elbow?: boolean;
}
interface Item extends Wanted, Placed { at: Point; shapes: Element[]; words: number }

const TAG_GAP = 6;
const TAG_ICON = 24;                     // the height of an icon in a tag
const TAG_OUTLINE = 2;                   // how far the white line round an icon reaches out, in pixels
const TAG_BESIDE = 30;                   // from a bumper's tag to the trigger's, beside it
const TAG_LETTER = 12;                   // the width of a letter of a word in a tag
const LEADER_BEND = { x: 18, y: 14 };    // how far a leader runs slanted before it goes straight into the block
const LEADER_ROUND = 10;                 // how far before a bend a leader starts to curve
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

let iconCount = 0;
const tags = new Map<string, SVGGElement>();                  // the blocks that are drawn: where they stand and how they were drawn are changed in place, so they can move

/** an icon as a nested svg of the drawing: its width follows its own proportions */
function tagIcon(name: string): Element {
  const element = new DOMParser().parseFromString(iconSource(name, `tag${iconCount}`), 'image/svg+xml').documentElement;
  iconCount += 1;
  const [, , width, height] = (element.getAttribute('viewBox') ?? '0 0 16 16').split(/[ ,]+/).map(Number);
  element.setAttribute('height', String(TAG_ICON));
  element.setAttribute('width', String((TAG_ICON * width) / height));
  addOutline(element, TAG_OUTLINE);
  return element;
}

const isStickClick = (name?: string) => name === 'LeftStick' || name === 'RightStick';

/** what a tag holds for what is sent: its icons (the mark of "unassigned" for nothing), or else its name in words */
function contents(target: Parameters<typeof look>[0]): { icons: string[]; text: string } {
  const sent = look(target);
  if (sent.icons.length) return { icons: sent.icons, text: '' };
  return sent.label === look('NONE').label ? { icons: ['unassigned'], text: '' } : { icons: [], text: sent.label };
}

/** a block of what was mapped: the icons of the outputs (the block only exists for what is mapped), after a word if given */
function measure({ text, icons }: Wanted) {
  const shapes = icons.map(tagIcon);
  const words = text.length * TAG_LETTER;
  const width = 6 + words + (text ? TAG_GAP : 0) + shapes.reduce((sum, icon) => sum + Number(icon.getAttribute('width')), 0) + TAG_GAP * (shapes.length - 1);
  return { shapes, words, width };
}

/** a path through the points, the bends rounded (a quadratic curve each, so every path has the same commands and can move into another) */
function rounded(points: Point[]): string {
  const toward = (from: Point, to: Point, by: number): Point => {
    const length = Math.hypot(to.x - from.x, to.y - from.y) || 1;
    const step = Math.min(by, length / 2);
    return { x: from.x + ((to.x - from.x) / length) * step, y: from.y + ((to.y - from.y) / length) * step };
  };
  let path = `M${points[0].x} ${points[0].y}`;
  for (let index = 1; index < points.length - 1; index += 1) {
    const before = toward(points[index], points[index - 1], LEADER_ROUND);
    const after = toward(points[index], points[index + 1], LEADER_ROUND);
    path += `L${before.x} ${before.y}Q${points[index].x} ${points[index].y} ${after.x} ${after.y}`;
  }
  const last = points.at(-1)!;
  return `${path}L${last.x} ${last.y}`;
}

/** the leader: bent once, slanted from the element, then straight into the tag's side that faces the device; it runs on under the block, to its middle.
 *  `start` is where it touches the element */
function leader({ from, at, width, edge, name, edgeStart, element, elbow }: Item) {
  const half = width / 2;
  const towards = { left: [half, 0], right: [-half, 0], top: [0, TAG_HEIGHT / 2], bottom: [0, -TAG_HEIGHT / 2] }[edge ?? 'right'];
  const end = { x: at.x + towards[0], y: at.y + towards[1] };
  const bendAt = { x: end.x + Math.sign(towards[0]) * LEADER_BEND.x, y: end.y + Math.sign(towards[1]) * LEADER_BEND.y };
  if (elbow) {
    const side = edgeToward(name!, from, { x: from.x + 200, y: from.y }, element);
    return { start: side, path: rounded([side, { x: end.x, y: side.y }, end]) };
  }
  const start = edgeStart ? edgeToward(name!, from, bendAt, element) : from;
  return { start, path: rounded([start, bendAt, end, at]) };
}

/** the part of the drawing the focus is on when it is this tag's turn: the d-pad is one part, and so are the directions of a stick */
const focusOf = ({ name, key }: Wanted) => (key ? `${key.split(':')[0]}Stick` : isDPad(name) ? 'DPad' : name!);

/** the drawn input a tag belongs to, on the tag's own face */
const inputOf = (tag: SVGElement) => $<SVGElement>(`[data-part="${tag.dataset.input}"], [data-top="${tag.dataset.input}"]`, tag.closest('.face')!);
/** which of the four a tag of the d-pad or of a stick stands for */
const wayOf = ({ name, key }: Wanted) => (key ? key.split(':')[1] : isDPad(name) ? name!.slice(4).toLowerCase() : '');

/** a block of the front, the back or the top: made, or (when its input already has one) moved and changed where it is; its leader goes with it */
function addTag(face: Face, item: Item): void {
  const { at, text, shapes, words, width, name, key } = item;
  const id = `${face}:${key ?? name}`;
  let tag = tags.get(id);
  if (!tag) {
    const made = $<SVGGElement>('.tag--source').cloneNode(true) as SVGGElement;
    made.classList.remove('tag--source');
    made.classList.add('is-new');
    made.addEventListener('animationend', () => made.classList.remove('is-new'), { once: true });
    tag = made;
    $(`.face--${face} .tags`).append(tag);
    showOn(made, () => inputOf(made), () => made.dataset.way);
    tags.set(id, tag);
  }
  tag.classList.remove('is-leaving');
  tag.dataset.input = focusOf(item);
  tag.dataset.way = wayOf(item);
  const [line, block, dot] = tag.children as unknown as [SVGPathElement, SVGGElement, SVGCircleElement];
  const [box, label] = block.children as unknown as [SVGRectElement, SVGTextElement];
  const { path, start } = leader(item);
  line.setAttribute('d', path);
  line.style.setProperty('d', `path('${path}')`);
  Object.assign(dot.style, { cx: `${start.x}px`, cy: `${start.y}px` });
  block.style.transform = `translate(${at.x}px, ${at.y}px)`;
  Object.assign(box.style, { x: `${-width / 2}px`, y: `${-TAG_HEIGHT / 2}px`, width: `${width}px`, height: `${TAG_HEIGHT}px`, rx: `${TAG_HEIGHT / 2}px` });
  block.querySelectorAll('svg').forEach((old) => old.remove());
  let x = -width / 2 + 3;
  label.textContent = text;
  if (text) {
    label.setAttribute('x', String(x + words / 2));
    x += words + TAG_GAP;
  }
  for (const icon of shapes) {
    icon.setAttribute('x', String(x));
    icon.setAttribute('y', String(-TAG_ICON / 2));
    block.append(icon);
    x += Number(icon.getAttribute('width')) + TAG_GAP;
  }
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
      const [x, y] = AROUND[input.slice(4).toLowerCase() as keyof typeof AROUND];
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
    const centre = middle(`${stick}Stick`);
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
  for (const item of items) addTag(item.face, item);
  // the blocks of what is not mapped any more fade out, then go
  const kept = new Set(items.map((item) => `${item.face}:${item.key ?? item.name}`));
  for (const [id, tag] of tags) {
    if (kept.has(id)) continue;
    tags.delete(id);
    inputOf(tag).classList.remove('is-hover', 'is-pressed');      // no pointer leaves what is gone
    point(inputOf(tag));
    tag.classList.add('is-leaving');
    tag.addEventListener('animationend', () => tag.remove(), { once: true });
  }
}
