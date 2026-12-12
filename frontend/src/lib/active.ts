// SPDX-License-Identifier: GPL-3.0-only
// What looks focused has the attribute `data-active`: one in the page and one in each popup. Opening a popup moves the browser's
// focus into it, but the button that opened it keeps the mark, until something else in its own layer takes it. An attribute, not a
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
  // While a button of the mouse is down the browser moves the focus, but the mark waits for the click: otherwise a control would
  // light up at the press and change again at the release (a tab: lit grey, then blue), and the one it leaves would fade twice.
  let pressed = false;
  const release = () => { pressed = false; };
  document.addEventListener('pointerdown', () => { pressed = true; }, true);
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);
  document.addEventListener('focusin', (event) => {
    const element = event.target as Element;
    if (!pressed && element.matches(CONTROL) && !element.matches(PASSIVE)) activate(layerOf(element), element);
  });
  // a click also counts where the browser gives no focus for it; one beside every control lets go. Before the page's own
  // handlers (capture), which may move the focus from the picture to a block.
  document.addEventListener('click', (event) => {
    const target = event.target as Element;
    const control = target.closest(CONTROL);
    if (control?.matches(PASSIVE)) return;
    if (control) activate(layerOf(control), control);
    else if (!target.closest('label')) activate(layerOf(target), null);
  }, true);
}
