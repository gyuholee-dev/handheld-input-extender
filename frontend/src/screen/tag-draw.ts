// SPDX-License-Identifier: GPL-3.0-only
// The drawing of the tags: the block with its icons, and the leader to the input. What is wanted and where it stands is tags.ts.
import { dpadWay, isDPad, stickPart } from './catalog';
import { $, iconSource } from './dom';
import { edgeToward, type Point } from './geometry';
import { point, showOn } from './hits';
import { addOutline } from './icon-outline';
import { TAG_HEIGHT, type Edge, type Placed } from './tag-layout';

export type Face = 'front' | 'back' | 'top';
/** a tag that is wanted: whose it is, where it starts and what is in it */
export interface Wanted {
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
export interface Item extends Wanted, Placed { at: Point; shapes: Element[]; words: number }

const TAG_GAP = 6;
const TAG_ICON = 24;                     // the height of an icon in a tag
const TAG_OUTLINE = 2;                   // how far the white line round an icon reaches out, in pixels
const TAG_LETTER = 12;                   // the width of a letter of a word in a tag
const LEADER_BEND = { x: 18, y: 14 };    // how far a leader runs slanted before it goes straight into the block
const LEADER_ROUND = 10;                 // how far before a bend a leader starts to curve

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

/** a block of what was mapped: the icons of the outputs (the block only exists for what is mapped), after a word if given */
export function measure({ text, icons }: Wanted) {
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
const focusOf = ({ name, key }: Wanted) => (key ? stickPart(key.split(':')[0]) : isDPad(name) ? 'DPad' : name!);

/** the drawn input a tag belongs to, on the tag's own face */
const inputOf = (tag: SVGElement) => $<SVGElement>(`[data-part="${tag.dataset.input}"], [data-top="${tag.dataset.input}"]`, tag.closest('.face')!);
/** which of the four a tag of the d-pad or of a stick stands for */
const wayOf = ({ name, key }: Wanted) => (key ? key.split(':')[1] : isDPad(name) ? dpadWay(name!) : '');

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

/** draws every block that is wanted; the blocks of what is not mapped any more fade out, then go */
export function showTags(items: Item[]): void {
  for (const item of items) addTag(item.face, item);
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
