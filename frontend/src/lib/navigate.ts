// SPDX-License-Identifier: GPL-3.0-only
// Everything can be reached with the arrow keys, Enter and Escape (what the controller sends in Steam's desktop layout):
// an arrow moves the focus to the nearest thing that way on the screen, Page Up and Page Down to the zone above or below (see
// ZONES). Escape is the browser's own: it closes a popup.

export type Way = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';
export interface Box { left: number; top: number; right: number; bottom: number }

/** The index of the box to go to from `from`, or -1. What is in line with it is nearer than what is off to a side. */
export function nearest(from: Box, boxes: Box[], way: Way): number {
  const vertical = way === 'ArrowUp' || way === 'ArrowDown';
  const sign = way === 'ArrowDown' || way === 'ArrowRight' ? 1 : -1;
  const along = (b: Box) => (vertical ? [b.top, b.bottom] : [b.left, b.right]);
  const across = (b: Box) => (vertical ? [b.left, b.right] : [b.top, b.bottom]);
  const middle = ([a, b]: number[]) => (a + b) / 2;
  let best = -1, score = Infinity;
  boxes.forEach((box, index) => {
    const ahead = (middle(along(box)) - middle(along(from))) * sign;
    if (ahead <= 1) return;
    const [a1, a2] = along(from), [b1, b2] = along(box);
    const gap = Math.max(0, sign > 0 ? b1 - a2 : a1 - b2);
    const [c1, c2] = across(from), [d1, d2] = across(box);
    const aside = Math.max(0, d1 - c2, c1 - d2);
    // left and right never leave the row; up and down may drift to a side, though not far
    if (vertical ? aside > ahead * 2 : aside > 0) return;
    // in line first (nothing aside), then the nearest; the offset of the middles settles ties
    const value = gap + aside * 4 + ahead * 0.1 + Math.abs(middle(across(box)) - middle(across(from))) * 0.2;
    if (value < score) { score = value; best = index; }
  });
  return best;
}

const FOCUSABLE = 'button:not(:disabled):not([tabindex="-1"]), input:not(:disabled):not([type=file]), a[href]';

const visible = (element: HTMLElement) => element.checkVisibility({ visibilityProperty: true });

// What lies one above the other, in the page and in a popup: head, tabs, body, foot. Up and down go from one to the next without
// fail: within the body first, and out of it only from its top or bottom.
const ZONES = ['#header, .modal__head', '.tabbar__tabs', 'main, .modal__body', '#footer, .modal__foot'];
const BODY = 2;
const zoneOf = (element: Element) => ZONES.findIndex((zone) => element.closest(zone));

/** The index of the box to go to when a zone is entered going `way`: in its first row from that side, the one the least to a
 * side of `from`. -1 when there is none. */
export function entry(from: Box, boxes: Box[], way: 'ArrowUp' | 'ArrowDown'): number {
  if (!boxes.length) return -1;
  const edge = way === 'ArrowDown' ? Math.min(...boxes.map((b) => b.top)) : Math.max(...boxes.map((b) => b.bottom));
  const aside = (b: Box) => Math.abs((b.left + b.right) / 2 - (from.left + from.right) / 2);
  let best = -1;
  boxes.forEach((box, index) => {
    const row = way === 'ArrowDown' ? box.top < edge + 8 : box.bottom > edge - 8;
    if (row && (best < 0 || aside(box) < aside(boxes[best]))) best = index;
  });
  return best;
}

/** Where up or down leads from `active`, or undefined to stay. */
function vertical(active: HTMLElement, zone: number, all: HTMLElement[], way: 'ArrowUp' | 'ArrowDown'): HTMLElement | undefined {
  const sign = way === 'ArrowDown' ? 1 : -1;
  const from = active.getBoundingClientRect();
  const boxOf = (e: HTMLElement) => e.getBoundingClientRect();
  if (zone === BODY) {
    // what is scrolled out of view is reached only from within the area it scrolls in
    const area = scrollerOf(active);
    const inside = all.filter((e) => e !== active && zoneOf(e) === BODY && (inView(e) || scrollerOf(e) === area));
    const found = inside[nearest(from, inside.map(boxOf), way)];
    if (found) return found;
    // nothing in line, but still something further that way, far to a side: the body is not at its end yet
    const further = inside.filter((e) => sign > 0 ? boxOf(e).top >= from.bottom - 1 : boxOf(e).bottom <= from.top + 1);
    if (further.length) return further[entry(from, further.map(boxOf), way)];
  }
  return beyond(from, zone, all, way);
}

/** The area `element` scrolls up and down in, or null. */
function scrollerOf(element: HTMLElement): HTMLElement | null {
  for (let area = element.parentElement; area; area = area.parentElement) {
    if (area.scrollHeight > area.clientHeight && /auto|scroll/.test(getComputedStyle(area).overflowY)) return area;
  }
  return null;
}

/** Whether `element` shows in what it scrolls in (true when in nothing that scrolls). */
function inView(element: HTMLElement): boolean {
  const view = scrollerOf(element)?.getBoundingClientRect();
  const box = element.getBoundingClientRect();
  return !view || (box.bottom > view.top + 1 && box.top < view.bottom - 1);
}

/** Where leaving a zone up or down leads: into the next one that has something, or undefined. */
function beyond(from: Box, zone: number, all: HTMLElement[], way: 'ArrowUp' | 'ArrowDown'): HTMLElement | undefined {
  const sign = way === 'ArrowDown' ? 1 : -1;
  for (let next = zone + sign; next >= 0 && next < ZONES.length; next += sign) {
    let there = all.filter((e) => zoneOf(e) === next);
    // a zone is entered at what is in view, not at what is scrolled out of it
    const seen = there.filter(inView);
    if (seen.length) there = seen;
    if (there.length) return there[entry(from, there.map((e) => e.getBoundingClientRect()), way)];
  }
  return undefined;
}

/** What the arrows move in: the popup on top, else the page. */
const scope = (): ParentNode => [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body;

function onKey(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const input = active instanceof HTMLInputElement ? active : null;
  if (event.key === 'Enter' && input?.type === 'checkbox') {
    event.preventDefault();
    input.click();
    return;
  }
  const page = event.key === 'PageUp' ? 'ArrowUp' : event.key === 'PageDown' ? 'ArrowDown' : null;
  if (!page && !event.key.startsWith('Arrow')) return;
  const way = page ?? (event.key as Way);
  // left and right stay with what uses them itself: a slider and the text being typed
  if (input && (way === 'ArrowLeft' || way === 'ArrowRight') && ['range', 'text', 'number'].includes(input.type)) return;
  const root = scope();
  const all = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(visible);
  event.preventDefault();
  if (!active || !all.includes(active)) {
    // start at the upper left of the page's content
    const corner = (e: HTMLElement) => { const box = e.getBoundingClientRect(); return box.left + box.top; };
    (all.filter((e) => e.closest('main')).sort((a, b) => corner(a) - corner(b))[0] ?? all[0])?.focus();
    return;
  }
  const zone = zoneOf(active);
  let next: HTMLElement | undefined;
  if (page) next = beyond(active.getBoundingClientRect(), zone, all, page);
  else if (zone >= 0 && (way === 'ArrowUp' || way === 'ArrowDown')) next = vertical(active, zone, all, way);
  else {
    const others = all.filter((e) => e !== active);
    next = others[nearest(active.getBoundingClientRect(), others.map((e) => e.getBoundingClientRect()), way)];
  }
  next?.focus();
  next?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export function startNavigation(): void {
  window.addEventListener('keydown', onKey);
}
