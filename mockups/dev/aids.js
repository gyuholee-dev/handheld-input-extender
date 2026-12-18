// SPDX-License-Identifier: GPL-3.0-only
// DEVELOPMENT ONLY, not part of the app: aids drawn over the device screen. They are made here, so the screen's own markup has none.
import './aids.scss';
import { app } from '../screen/dom.js';

// the 2x2 grid lines over main
const lines = document.createElement('div');
lines.className = 'grid-lines';
document.querySelector('.main').append(lines);

// the samples of the font sizes (base 20px = 1rem), in the middle of the touch page
const SIZES = ['0.8rem · 16px', '1rem · 20px', '1.2rem · 24px', '1.4rem · 28px', '2rem · 40px'];
const sample = document.createElement('ul');
sample.className = 'type-sample';
sample.append(...SIZES.map((size) => Object.assign(document.createElement('li'), { textContent: `${size} 가나다 Aa` })));
document.querySelector('.touch__area').append(sample);

// the stand-in's (index.html) button switches the grid lines
addEventListener('message', ({ data }) => {
  if (typeof data?.grid === 'boolean') lines.classList.toggle('is-on', data.grid);
});

// the stand-in's colour picker: a solid colour in place of the background
addEventListener('message', ({ data }) => {
  if (typeof data?.background === 'string') app.style.backgroundColor = data.background;
});
