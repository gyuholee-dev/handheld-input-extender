// SPDX-License-Identifier: GPL-3.0-only
// State to screen: the classes on .app say what is shown, the camera moves, the tags and the side menu are drawn.
import { camera, place } from './camera.js';
import { $, $$, app, part } from './dom.js';
import { isRear, isStick, isTop } from './inputs.js';
import { drawPanel, drawSlots } from './panel.js';
import { state } from './state.js';
import { drawTags } from './tags.js';

const SLOTS_RADIUS = 23;                 // the radius of a stick's hole on the drawing, which the slots stand round

/** what has a mapping is coloured; the hole of a stick is its four directions, the head is its click */
function markMapped() {
  const mapped = (name) => name in state.mapped;
  $$('[data-part]').forEach((element) => element.classList.toggle('is-mapped', mapped(element.dataset.part)));
  $$('[data-top]').forEach((element) => element.classList.toggle('is-mapped', mapped(element.dataset.top)));
  $$('[data-dir]').forEach((element) => element.classList.toggle('is-mapped', element.dataset.dir in state.directions));
  $$('[data-ghost], [data-ghost-back]').forEach((element) => element.classList.toggle('is-mapped', mapped(element.dataset.ghost ?? element.dataset.ghostBack)));
}

export function render() {
  const { selected, view, listing } = state;
  app.dataset.view = view;
  app.classList.toggle('profiles-open', state.menu);
  $$('.rail__side [data-profile]').forEach((row) => row.classList.toggle('is-current', Number(row.dataset.profile) === state.profile));
  app.classList.toggle('zoomed', Boolean(selected));
  app.classList.toggle('stick-zoomed', isStick(selected));
  app.classList.toggle('rear', isRear(selected));
  app.classList.toggle('from-top', isTop(selected));
  app.classList.toggle('listing', listing);
  $$('.rail [data-view]').forEach((button) => button.classList.toggle('is-current', button.dataset.view === view));
  $$('[data-part]').forEach((element) => element.classList.toggle('is-on', element.dataset.part === selected));
  $$('[data-top]').forEach((element) => element.classList.toggle('is-on', element.dataset.top === selected));
  markMapped();
  drawTags();
  $('.corner__name').textContent = state.profiles[state.profile].name;

  const shot = camera();
  $('.camera').style.transform = `translate(${shot.x}px, ${shot.y}px) scale(${shot.scale})`;
  if (view === 'touch' && !selected) place($('.touch__area'), part('Screen').getBBox(), shot);
  if (!selected) return;                 // the side menu and the slots leave as they are
  app.classList.toggle('menu-left', shot.menuLeft);
  $('.panel').classList.toggle('at-left', shot.menuLeft);
  drawPanel();
  if (!isStick(selected)) return;
  const slots = $('.slots');
  Object.assign(slots.style, { left: `${shot.atX}px`, top: `${shot.atY}px` });
  slots.style.setProperty('--radius', `${SLOTS_RADIUS * shot.scale}px`);
  drawSlots();
}
