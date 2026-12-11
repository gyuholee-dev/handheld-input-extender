// SPDX-License-Identifier: GPL-3.0-only
// Everything can be reached with the arrow keys, Enter and Escape (what the controller sends in Steam's desktop layout):
// an arrow moves the focus to the nearest thing that way on the screen. Escape is the browser's own: it closes a popup.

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
  if (!event.key.startsWith('Arrow')) return;
  const way = event.key as Way;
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
  const others = all.filter((e) => e !== active);
  const next = others[nearest(active.getBoundingClientRect(), others.map((e) => e.getBoundingClientRect()), way)];
  next?.focus();
  next?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

export function startNavigation(): void {
  window.addEventListener('keydown', onKey);
}
