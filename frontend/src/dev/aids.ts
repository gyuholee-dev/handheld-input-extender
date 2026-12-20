// SPDX-License-Identifier: GPL-3.0-only
// Development only: loaded by the screen when it is in the frame of the development page (dev/index.html, ?dev). It draws
// aids over the screen and takes what the page's controls send: controller buttons, the face shown, the grid lines, a
// background.
import './aids.scss';
import { INPUTS } from '@/lib/inputs';
import { press } from '../screen/actions';
import { isStick } from '../screen/catalog';
import { $, app } from '../screen/dom';
import { render } from '../screen/render';
import { state } from '../screen/state';
import { RING, TOP_RING } from '../screen/tag-layout';

// the buttons that move about while they are not taken as the input to map: the keys electron/control.js makes of them
const KEYS: Record<string, KeyboardEventInit> = {
  South: { key: 'Enter' }, East: { key: 'Escape' }, LeftBumper: { key: 'Tab', shiftKey: true }, RightBumper: { key: 'Tab' },
  DPadUp: { key: 'ArrowUp' }, DPadDown: { key: 'ArrowDown' }, DPadLeft: { key: 'ArrowLeft' }, DPadRight: { key: 'ArrowRight' },
};

// the 2x2 grid lines over main
const lines = document.createElement('div');
lines.className = 'grid-lines';
$('.main').append(lines);

// the shapes the tags stand on (screen/tag-layout.ts), on the drawing of each face; shown with the grid lines
for (const [face, ring] of [['front', RING], ['back', RING], ['top', TOP_RING]] as const) {
  const shape = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  Object.entries({ class: 'guide-ring', x: ring.left, y: ring.top, width: ring.right - ring.left, height: ring.bottom - ring.top, rx: ring.radius })
    .forEach(([name, value]) => shape.setAttribute(name, String(value)));
  $(`.face--${face}`).append(shape);
}

// the samples of the font sizes (base 20px = 1rem), in the middle of the touch page
const SIZES = ['0.8rem · 16px', '1rem · 20px', '1.2rem · 24px', '1.4rem · 28px', '2rem · 40px'];
const sample = document.createElement('ul');
sample.className = 'type-sample';
sample.append(...SIZES.map((size) => Object.assign(document.createElement('li'), { textContent: `${size} 가나다 Aa` })));
$('.touch__area').append(sample);

addEventListener('message', ({ data }) => {
  if (typeof data?.grid === 'boolean') {
    lines.classList.toggle('is-on', data.grid);
    app.classList.toggle('has-grid', data.grid);
  }
  if (typeof data?.background === 'string') app.style.backgroundColor = data.background;
  if (typeof data?.brightness === 'number') app.style.setProperty('--picture-brightness', `${data.brightness}%`);
  if (typeof data?.picture === 'boolean') app.classList.toggle('no-picture', !data.picture);
  if (data?.face && !state.selected) {          // chosen, not toggled: front, rear (back) or top
    state.face = data.face === 'rear' ? 'back' : data.face;
    render();
  }
  const id: unknown = data?.key;
  if (typeof id !== 'string' || !(id in INPUTS || isStick(id))) return;
  if (state.pressing && state.view === 'buttons') press(id);
  else if (KEYS[id]) dispatchEvent(new KeyboardEvent('keydown', { ...KEYS[id], cancelable: true }));
});
