// SPDX-License-Identifier: GPL-3.0-only
// Everything can be reached with the arrow keys, Enter and Escape (the d-pad, A and B of the controller): an arrow moves the focus
// to the nearest thing that way on the screen. What has the focus carries `data-active` (not :focus-visible: the controller's presses
// arrive while the document may not have the browser's focus). A click or a touch lets go of it. LB and RB (Shift+Tab and
// Tab) step through the views, whatever is open; the focus never goes on by itself, to where nothing is seen. A slider with the
// focus is moved only after A took it into adjusting: then left and right move it, up and down go on, B lets go of it.
import { select, stay } from './actions';
import { $, $$, app, paintSlider } from './dom';
import { slotsOf } from './catalog';
import { render } from './render';
import { state, type View } from './state';

const FOCUSABLE = 'button, input, [data-part], [data-top]';
const WAYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
const MARK = 'data-active';
const ADJUSTING = 'data-adjusting';        // on the slider with the focus, while left and right move it
// for the pointer only, no arrow goes to them: the buttons along the top and the bottom, the four on the edges that turn the device, the one
// that deletes a profile (its row is what the focus is on) and the one that closes a notice (by touch or mouse only)
const UNAIMED = '.frame__top button, .frame__mode, .frame__keys button, .frame__arrow, .sheet__remove, .frame__dismiss';

let opener: HTMLElement | null = null;                       // what opened the side menu of an input, to go back to
let cursor: { x: number; y: number } | null = null;          // where the mouse or the touch was last

const marked = () => document.querySelector<HTMLElement>(`[${MARK}]`);
/** an element the focus can go to: of the page or of the drawing */
type Target = HTMLElement;
type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>;
// what is hidden by a state of the screen takes no pointer either (that is set at once, while the fading takes a moment)
// (the drawing answers on the whole device only: not while an input is zoomed into, nor under another view)
const reachable = (element: Element | null | undefined): boolean => !!element && element.checkVisibility({ visibilityProperty: true }) && getComputedStyle(element).pointerEvents !== 'none'
  && !(element.closest('.board') && (state.selected || state.view !== 'buttons'));
const aimable = (element: Element): boolean => reachable(element) && !element.matches(UNAIMED);

function mark(element: Element | null): void {
  marked()?.removeAttribute(ADJUSTING);
  marked()?.removeAttribute(MARK);
  element?.setAttribute(MARK, '');
}

function go(element: Target | null | undefined): void {
  if (!element) return;
  mark(element);
  element.focus({ preventScroll: true });
  element.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** where an element stands for the arrows. The ring of a stick and its head have one middle: the ring stands at its top, above the head */
function boxOf(element: Target): Box {
  const box = element.getBoundingClientRect();
  if (!/^[LR]Stick$/.test(element.dataset.part ?? '')) return box;
  return { left: box.left, right: box.right, top: box.top, bottom: box.top + box.height / 4 };
}

/** the nearest box that way from `from`: what is in line with it first; off the line only when nothing is in line */
function nearest(from: Box, elements: Target[], way: string): Target | null {
  const vertical = way === 'ArrowUp' || way === 'ArrowDown';
  const sign = way === 'ArrowDown' || way === 'ArrowRight' ? 1 : -1;
  const along = (b: Box) => (vertical ? [b.top, b.bottom] : [b.left, b.right]);
  const across = (b: Box) => (vertical ? [b.left, b.right] : [b.top, b.bottom]);
  const middle = ([a, b]: number[]) => (a + b) / 2;
  let best: Target | null = null;
  let score = Infinity;
  for (const element of elements) {
    const box = boxOf(element);
    const ahead = (middle(along(box)) - middle(along(from))) * sign;
    if (ahead <= 1) continue;
    const [a1, a2] = along(from);
    const [b1, b2] = along(box);
    const gap = Math.max(0, sign > 0 ? b1 - a2 : a1 - b2);
    const [c1, c2] = across(from);
    const [d1, d2] = across(box);
    const aside = Math.max(0, d1 - c2, c1 - d2);
    const offLine = vertical ? aside > ahead * 2 : aside > 0;
    const value = (offLine ? 100000 : 0) + gap + aside * 4 + ahead * 0.1 + Math.abs(middle(across(box)) - middle(across(from))) * 0.2;
    if (value < score) { score = value; best = element; }
  }
  return best;
}

/** the thing nearest to the last place of the cursor (a mouse or a touch), where the focus comes back to after a click let go of it */
function nearCursor(): Target | undefined {
  if (!cursor) return undefined;
  const { x, y } = cursor;
  let best: Target | undefined;
  let score = Infinity;
  for (const element of $$(FOCUSABLE).filter(aimable)) {
    const box = element.getBoundingClientRect();
    const value = Math.hypot(Math.max(0, box.left - x, x - box.right), Math.max(0, box.top - y, y - box.bottom));
    if (value < score) { score = value; best = element; }
  }
  return best;
}

/** where the focus starts, and where it goes when what had it left the screen */
function home(): Target | undefined {
  let wanted: (Target | null)[] = [opener, $('.rail [data-view].is-current')];
  if (state.menu) wanted = [$('.rail__side .is-current')];
  else if (state.selected && state.listing) wanted = $$('.choices button');
  else if (state.selected) wanted = [slotsOf(state.selected) ? document.querySelector<HTMLElement>('.slot.is-on') : null, $('.panel__default'), $('.panel .sheet__close')];
  return wanted.find(reachable) ?? undefined;
}

function activate(element: Target): void {
  if (!state.selected && element.matches('[data-part], [data-top]')) opener = element;
  element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
  // the screen changed under it: the list and the side menu start anew, else it stays where it can
  if (marked() === element && (!reachable(element) || element === opener)) go(home() ?? element);
}

function stepView(by: -1 | 1): void {
  const views = $$('.rail [data-view]').map((button) => button.dataset.view as View);
  state.view = views[(views.indexOf(state.view) + by + views.length) % views.length]!;
  state.menu = false;
  opener = null;
  select(null);
  if (marked()) go(home());
}

function back(): void {
  if (state.listing) { state.listing = false; render(); }
  else if (state.selected) select(null);
  else if (state.menu) {
    state.menu = false;
    render();
    opener = $('.rail__profile');
  } else return;
  if (marked()) go(home());
}

/** a key of the keyboard, or what the controller stands for; true when it was used */
export function navigate(key: string): boolean {
  const active = marked();
  const adjusting = !!active?.hasAttribute(ADJUSTING);
  if (key === 'Escape') {
    stay();
    if (adjusting) active!.removeAttribute(ADJUSTING);
    else back();
    return true;
  }
  if (key === 'Enter') {
    const slider = !!active?.matches('input[type=range]');
    if (!active || !reachable(active) || (!slider && active.matches('input'))) return false;
    stay();
    if (slider) active.setAttribute(ADJUSTING, '');
    else activate(active);
    return true;
  }
  if (key === 'Backspace') {                // on a profile's line: deletes it, as the button on the line does
    const remove = active && reachable(active) ? active.parentElement?.querySelector<HTMLButtonElement>('.sheet__remove') : null;
    if (!remove) return false;
    stay();
    remove.click();
    return true;
  }
  if (!WAYS.includes(key)) return false;
  // left and right are the slider's own while it is adjusted; up and down let go of it and go on
  if (adjusting && (key === 'ArrowLeft' || key === 'ArrowRight')) return false;
  stay();
  active?.removeAttribute(ADJUSTING);
  if (!active || !reachable(active)) {
    const from = !active ? nearCursor() : undefined;      // after a click: at the cursor; when what had it left the screen: at home
    cursor = null;
    go(from ?? home());
    return true;
  }
  const from = boxOf(active);
  let others = $$(FOCUSABLE).filter((element) => element !== active && aimable(element));
  // left and right of a slider go only to what is in line with it: with nothing there the focus stays on it
  if (active.matches('input[type=range]') && (key === 'ArrowLeft' || key === 'ArrowRight')) others = others.filter((element) => {
    const box = boxOf(element);
    return box.top < from.bottom && box.bottom > from.top;
  });
  go(nearest(from, others, key));
  return true;
}

export function bindNavigation(): void {
  $$('[data-part], [data-top]').forEach((element) => element.setAttribute('tabindex', '0'));
  addEventListener('keydown', (event) => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || app.inert) return;   // inert: locked
    if (event.key === 'Tab') {
      event.preventDefault();
      if (!event.repeat) stepView(event.shiftKey ? -1 : 1);
    } else if (navigate(event.key)) event.preventDefault();
  });
  app.addEventListener('focusin', (event) => { const target = event.target as Element; if (target.matches(':focus-visible')) mark(target); });
  app.addEventListener('input', (event) => { const target = event.target as Element; if (target.matches('input[type=range]')) paintSlider(target as HTMLInputElement); });
  app.addEventListener('pointermove', (event) => { cursor = { x: event.clientX, y: event.clientY }; });
  app.addEventListener('pointerdown', (event) => { cursor = { x: event.clientX, y: event.clientY }; });
  // a click with the mouse or a touch (not Enter, which has no position) lets go of the mark, and of the focus of the button it
  // pressed: else that button keeps the browser's focus and answers Enter of the controller (A) without a mark
  app.addEventListener('click', (event) => {
    if (!event.detail) return;
    mark(null);
    opener = null;
    const focused = document.activeElement;
    if (focused instanceof HTMLButtonElement && app.contains(focused)) focused.blur();
  }, true);
}
