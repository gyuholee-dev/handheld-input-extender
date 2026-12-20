// SPDX-License-Identifier: GPL-3.0-only
// Development only: every icon as it is (left) and as the tags draw it (right).
import { addOutline } from '../screen/icon-outline';
const ICONS = import.meta.glob<string>('../assets/icons/*.svg', { query: '?raw', import: 'default', eager: true });
let count = 0;
const make = (source: string): Element => {
  count += 1;
  const text = source.slice(source.indexOf('<svg')).replaceAll('id="', `id="p${count}-`).replaceAll('url(#', `url(#p${count}-`);
  const svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  svg.setAttribute('width', '24'); svg.setAttribute('height', '24'); svg.classList.add('icon');
  return svg;
};
const nameOf = (path: string) => path.split('/').pop()!.replace('.svg', '');
// three groups, in this order: the app title, the icons every screen uses, and the inputs and outputs (the rest)
const COMMON = new Set(['close', 'plus', 'minus', 'check', 'more', 'settings', 'window-close', 'window-maximize', 'window-minimize',
  'web-on', 'web-off', 'input-keyboard', 'input-touch', 'input-dpad', 'input-buttons', 'monitor', 'press-input']);
const groupOf = (name: string) => (name.startsWith('app-title') ? 0 : COMMON.has(name) || name.startsWith('chevron-') || name.startsWith('arrow-') ? 1 : 2);
const GROUPS = ['앱 타이틀', '공용 아이콘', '입출력 아이콘'];
const sections = GROUPS.map((title) => {
  const section = document.createElement('section');
  const heading = document.createElement('div');
  heading.className = 'heading';
  heading.textContent = title;
  document.querySelector('main')!.append(heading, section);
  return section;
});
for (const [path, source] of Object.entries(ICONS)) {
  const name = nameOf(path);
  const figure = document.createElement('figure');
  const pair = document.createElement('div');
  pair.className = 'pair';
  const original = make(source);
  const tag = make(source);
  original.classList.add('icon--original');
  tag.classList.add('icon--tag');
  addOutline(tag, 2);
  pair.append(original, tag);
  figure.append(pair);
  figure.insertAdjacentHTML('beforeend', `<figcaption>${name}</figcaption>`);
  sections[groupOf(name)]!.append(figure);
}
