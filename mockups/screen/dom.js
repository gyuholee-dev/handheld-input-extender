// SPDX-License-Identifier: GPL-3.0-only
// Finding things on the page, and the icons.

export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

export const app = $('.app');
// (an arm of the d-pad is a shape of its own, inside the one input the d-pad is)
export const part = (name) => $(`[data-part="${name}"], [data-arm="${name}"]`);

const ICONS = import.meta.glob('../../frontend/src/assets/icons/*.svg', { query: '?raw', import: 'default', eager: true });

/** the text of an icon's svg; its ids start with `prefix`, so several icons can be in one page */
export function iconSource(name, prefix) {
  const svg = ICONS[`../../frontend/src/assets/icons/${name}.svg`] ?? '';
  return svg.slice(svg.indexOf('<svg')).replaceAll('id="', `id="${prefix}-`).replaceAll('url(#', `url(#${prefix}-`);
}

export function setIcon(element, name) {
  element.innerHTML = iconSource(name, name);
}
