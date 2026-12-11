// SPDX-License-Identifier: GPL-3.0-only
// What looks focused has the class `active`: one in the page and one in each popup. Opening a popup moves the browser's
// focus into it, but the button that opened it keeps the class, until something else in its own layer takes it.
import { create } from 'zustand';

/** the input of the block that is active in the page, for the picture of the device */
export const useActive = create<{ input: string | null }>(() => ({ input: null }));

const CONTROL = 'button, input, textarea, a';
const PASSIVE = '[data-passive]'; // used on what is selected, so it does not take the selection
const marked = new WeakSet<Element>();

const layerOf = (element: Element) => element.closest('dialog') ?? document.body;

// React writes the whole class name when it changes it: put ours back
const keeper = new MutationObserver((records) => {
  for (const { target } of records) {
    const element = target as Element;
    if (marked.has(element) && !element.classList.contains('active')) element.classList.add('active');
  }
});

function activate(layer: Element, next: Element | null): void {
  for (const element of layer.querySelectorAll('.active')) {
    if (element === next || layerOf(element) !== layer) continue;
    marked.delete(element);
    element.classList.remove('active');
  }
  if (next) {
    marked.add(next);
    next.classList.add('active');
    keeper.observe(next, { attributeFilter: ['class'] });
  }
  if (layer === document.body) useActive.setState({ input: next?.getAttribute('data-input') ?? null });
}

/** Nothing in the page is selected any more (what was is leaving the screen). */
export function releaseActive(): void {
  (document.activeElement as HTMLElement | null)?.blur();
  activate(document.body, null);
}

export function trackActive(): void {
  document.addEventListener('focusin', (event) => {
    const element = event.target as Element;
    if (element.matches(CONTROL) && !element.matches(PASSIVE)) activate(layerOf(element), element);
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
