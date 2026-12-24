// SPDX-License-Identifier: GPL-3.0-only
// Development only: every icon by name, each in its line, filled, accent and outlined-accent version.
import { drawIcon } from '../screen/icon';
import noto from '../assets/noto-sans/noto-sans-latin-wght-normal.woff2?url';
// the files as they are written, their letters as text in the font (the screen has them as shapes: icon-letters.ts)
const ICONS = import.meta.glob<string>(['../assets/icons/*.svg', '../assets/icons-line/*.svg'], { query: '?raw&text', import: 'default', eager: true });
// four groups, in this order: the app logo, the app title, the icons every screen uses, and the inputs and outputs (the rest)
const COMMON = new Set(['close', 'plus', 'minus', 'check', 'more', 'settings', 'window-close', 'window-maximize', 'window-minimize',
  'web-on', 'web-off', 'input-keyboard', 'input-touch', 'input-dpad', 'input-buttons', 'monitor', 'press-input', 'profile-list',
  'notice', 'help', 'warning', 'trash',
  'nav-profile', 'nav-buttons', 'nav-touch', 'nav-gyro', 'nav-extension']);
// a line version ('-line') belongs to the group of its filled one and comes right after it
const filledOf = (name: string) => name.replace(/-line$/, '');
const groupOf = (name: string) => (name === 'app-logo' ? 0 : name.startsWith('app-title') ? 1
  : COMMON.has(filledOf(name)) || name.startsWith('chevron-') || name.startsWith('arrow-') ? 2 : 3);
const GROUPS = ['앱 로고', '앱 타이틀', '공용 아이콘', '입출력 아이콘'];
const sections = GROUPS.map((title) => {
  const section = document.createElement('section');
  const heading = document.createElement('div');
  heading.className = 'heading';
  heading.textContent = title;
  document.querySelector('main')!.append(heading, section);
  return section;
});
// One row for each icon, every name in all its versions, drawn as the screen draws them (screen/icon.ts).
let count = 0;
const names = new Set(Object.keys(ICONS).map((path) => path.split('/').pop()!.replace('.svg', '')));
for (const name of [...names].filter((name) => !(name.endsWith('-line') && names.has(filledOf(name)))).sort((a, b) => a.localeCompare(b))) {
  const figure = document.createElement('figure');
  figure.id = name;                    // the row's anchor: icons.html#<name>
  const group = groupOf(name);
  const slot = (label: string) => {
    const column = document.createElement('div');
    column.className = 'slot';
    if (group === 0) { figure.style.display = 'block'; column.style.width = '420px'; }     // as wide as the logo, not as a column of icons
    const svg = drawIcon(ICONS, label, `p${++count}`)!;
    if (group === 0) svg.setAttribute('style', 'width: 420px; max-width: 100%; height: auto; aspect-ratio: 420 / 264; margin: 24px 0');     // the logo, large
    else { svg.setAttribute('width', '24'); svg.setAttribute('height', '24'); svg.classList.add('icon'); }
    column.append(svg);
    column.insertAdjacentHTML('beforeend', `<figcaption>${label}</figcaption>`);
    figure.append(column);
  };
  // the logo is one picture; every icon has its four versions
  (group === 0 ? [name] : [`${name}-line`, name, `${name}-accent`, `${name}-outline`]).forEach(slot);
  sections[group]!.append(figure);
}

// the letters are drawn in their font, loaded for this page only
document.fonts.add(await new FontFace('Noto Sans', `url(${noto})`, { weight: '100 900' }).load());

// the rows are made here, after the page has looked for the anchor of its address: go there now, and whenever it changes
const toAnchor = () => document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView({ block: 'center' });
addEventListener('hashchange', toAnchor);
toAnchor();
