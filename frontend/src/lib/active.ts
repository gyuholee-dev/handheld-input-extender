// SPDX-License-Identifier: GPL-3.0-only
// What looks focused has the attribute `data-active`: one in the page and one in each popup, and only where the controller or
// keyboard is, not after a click. Opening a popup moves the browser's focus into it, but the button that opened it keeps the mark,
// until something else in its own layer takes it. An attribute, not a
// class: React writes the whole class name when it changes one, which took the mark away for a moment (a flicker).
import { create } from 'zustand';

/** the input of the block that is active in the page, for the picture of the device */
export const useActive = create<{ input: string | null }>(() => ({ input: null }));

const CONTROL = 'button, input, textarea, a';
const PASSIVE = '[data-passive]'; // used on what is selected, so it does not take the selection
const MARK = 'data-active';

const layerOf = (element: Element) => element.closest('dialog') ?? document.body;

function activate(layer: Element, next: Element | null): void {
  for (const element of layer.querySelectorAll(`[${MARK}]`)) {
    if (element !== next && layerOf(element) === layer) element.removeAttribute(MARK);
  }
  next?.setAttribute(MARK, '');
  if (layer === document.body) useActive.setState({ input: next?.getAttribute('data-input') ?? null });
}

/** Nothing in the page is selected any more (what was is leaving the screen). */
export function releaseActive(): void {
  (document.activeElement as HTMLElement | null)?.blur();
  activate(document.body, null);
}

export function trackActive(): void {
  // Only where the controller or keyboard is (the browser's `:focus-visible`): a click with the mouse or a touch moves no mark, so
  // what is chosen by it shows only its choice, never the choice and a focus together.
  document.addEventListener('focusin', (event) => {
    const element = event.target as Element;
    // a passive one is marked only when the arrows bring the focus to it
    if (!element.matches(CONTROL) || (element.matches(PASSIVE) && !element.matches(':focus-visible'))) return;
    activate(layerOf(element), element.matches(':focus-visible') ? element : null);
  });
  // a click with the mouse or a touch (not Enter, which has no position) lets go of the mark of its layer. Before the page's own
  // handlers (capture).
  document.addEventListener('click', (event) => {
    if (event.detail === 0) return;
    const target = event.target as Element;
    if (target.closest(CONTROL)?.matches(PASSIVE)) return;
    activate(layerOf(target), null);
  }, true);
}
