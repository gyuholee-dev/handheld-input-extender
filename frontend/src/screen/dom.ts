// SPDX-License-Identifier: GPL-3.0-only
// Finding things on the page, and the icons. The markup (screen.html) is in the page before this is loaded (main.tsx), so what
// is asked for is there.
import { drawIcon } from './icon';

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

const ICONS = import.meta.glob<string>(['../assets/icons/*.svg', '../assets/icons-line/*.svg'], { query: '?raw', import: 'default', eager: true });

// (each copy has ids of its own: a mask named twice on the page is taken from the first, and is lost where that one is hidden)
let copies = 0;
export const iconSvg = (name: string) => drawIcon(ICONS, name, `${name}-${++copies}`);

// the icon of an element is named by its class: 'i-<name>' (icon.ts has the names)
const iconClasses = (element: Element) => [...element.classList].filter((name) => name.startsWith('i-'));

/** changes the icon's class and draws it; an empty name leaves the element without one */
export function setIcon(element: Element, name: string): void {
  element.classList.remove(...iconClasses(element));
  if (name) element.classList.add(`i-${name}`);
  const svg = name ? iconSvg(name) : null;
  element.replaceChildren(...(svg ? [svg] : []));
}

/** draws what the markup names */
export const drawIcons = () => $$('.icon').forEach((element) => {
  const [named] = iconClasses(element);
  if (named) setIcon(element, named.slice(2));
});
