// SPDX-License-Identifier: GPL-3.0-only
// The device screen of the mockup. The layout is in screen.html and styles/; the code is in screen/:
// state (what is shown), render (state to screen), actions (what is done), events (what the user does), tags and camera (the drawing).
import { bindBackdrop } from './screen/backdrop.js';
import { $$, app, setIcon } from './screen/dom.js';
import { bind } from './screen/events.js';
import { render } from './screen/render.js';

bind();
bindBackdrop();
app.classList.toggle('is-overlay', new URLSearchParams(location.search).has('overlay')); // over the game (electron/overlay-window.js)
$$('[data-icon]').forEach((element) => setIcon(element, element.dataset.icon));
render();                                  // the first drawing, with no motion
app.getBoundingClientRect();               // the styles are worked out as they are, so that what follows moves
app.classList.remove('is-starting');
new ResizeObserver(render).observe(app);
