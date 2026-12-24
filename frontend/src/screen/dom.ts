// SPDX-License-Identifier: GPL-3.0-only
// Finding things on the page, and the icons. The markup (screen.html) is in the page before this is loaded (main.tsx), so what
// is asked for is there.

export const $ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => root.querySelector<T>(selector)!;
export const $$ = <T extends Element = HTMLElement>(selector: string, root: ParentNode = document) => [...root.querySelectorAll<T>(selector)];

export const app = $('.app');
/** the filled part of a slider follows its value (styles/_slider.scss); after every change of it */
export function paintSlider(slider: HTMLInputElement): void {
  const min = Number(slider.min || 0);
  const max = Number(slider.max || 100);
  slider.style.setProperty('--fill', String((Number(slider.value) - min) / (max - min)));
}

/** a part of the drawing (an arm of the d-pad is a shape of its own, inside the one input the d-pad is) */
export const part = (name: string) => document.querySelector<SVGGeometryElement>(`[data-part="${name}"], [data-arm="${name}"]`);

const ICONS = import.meta.glob<string>('../assets/icons/*.svg', { query: '?raw', import: 'default', eager: true });

/** the text of an icon's svg; its ids start with `prefix`, so several icons can be in one page */
export function iconSource(name: string, prefix: string): string {
  const svg = ICONS[`../assets/icons/${name}.svg`] ?? '';
  return svg.slice(svg.indexOf('<svg')).replaceAll('id="', `id="${prefix}-`).replaceAll('url(#', `url(#${prefix}-`);
}

// (each copy has ids of its own: a mask named twice on the page is taken from the first, and is lost where that one is hidden)
let copies = 0;
export function setIcon(element: Element, name: string): void {
  element.innerHTML = iconSource(name, `${name}-${++copies}`);
}
