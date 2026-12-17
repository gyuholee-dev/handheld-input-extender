// SPDX-License-Identifier: GPL-3.0-only
// What the user does on the screen, and the messages of the controller stand-in.
import { assign, defaultOf, press, select, stay, toast, touchPart } from './actions.js';
import { $, $$, app } from './dom.js';
import { isStick } from './inputs.js';
import { INPUTS } from './names.js';
import { drawPanel } from './panel.js';
import { render } from './render.js';
import { state } from './state.js';

/** a row of the side menu's list */
function listItem(text) {
  const row = document.createElement('li');
  row.className = 'sheet__item';
  row.textContent = text;
  return row;
}

/** the list of the profiles in the side menu, and a row to add one */
function fillProfiles() {
  const add = listItem('+ 새 프로필');
  add.addEventListener('click', () => toast('프로필 추가 (시안에는 없음)'));
  const rows = state.profiles.map((profile, index) => {
    const row = listItem(profile.name);
    row.dataset.profile = index;
    row.addEventListener('click', () => { state.profile = index; render(); });
    return row;
  });
  $('.rail__side .sheet__list').replaceChildren(...rows, add);
}

/** the board: an input or the display is touched */
function bindBoard() {
  $('.board').addEventListener('click', (event) => {
    const target = event.target.closest('[data-part], [data-top]');
    const name = target?.dataset.part ?? target?.dataset.top;
    if (name) touchPart(name);
  });
}

function bindRail() {
  $$('.rail [data-view]').forEach((button) => button.addEventListener('click', () => { state.view = button.dataset.view; select(null); }));
  // the profile button of the nav opens the side menu, its head (with the close mark) closes it
  $$('.rail__profile, .rail__side .sheet__head').forEach((toggle) => toggle.addEventListener('click', () => {
    state.menu = !state.menu;
    state.view = 'buttons';
    select(null);
  }));
  $('.rail__settings').addEventListener('click', () => toast('환경설정 (시안에는 없음)'));
}

function bindPopup() {
  $$('.slot').forEach((slot) => slot.addEventListener('click', () => select(`${state.selected[0]}:${slot.dataset.dir}`)));
  $('.panel .sheet__close').addEventListener('click', () => select(null));
  $('.panel__default').addEventListener('click', () => assign(defaultOf(state.selected)));
  $('.panel__delete').addEventListener('click', () => assign('NONE'));
  $('.panel__more').addEventListener('click', () => { state.listing = true; render(); });
  $('.panel__back').addEventListener('click', () => { state.listing = false; render(); });
  $$('.choices button').forEach((button) => button.addEventListener('click', () => assign(button.dataset.out)));
  $('.sensitivity input').addEventListener('input', (event) => {
    state.sensitivity[state.selected[0]] = Number(event.target.value);
    drawPanel();
  });
}

/** the controller stand-in (index.html, or the device's own control) sends the pressed input and the face shown as messages */
function bindMessages() {
  addEventListener('message', ({ data }) => {
    if (data?.face && !state.selected) {
      // the face is chosen, not toggled: front, rear (back) or top
      const shown = { rear: 'rear', top: 'from-top' }[data.face];
      app.classList.remove('rear', 'from-top');
      if (shown) app.classList.add(shown);
    }
    if (typeof data?.key === 'string' && (data.key in INPUTS || isStick(data.key))) press(data.key);
  });
}

export function bind() {
  fillProfiles();
  app.addEventListener('pointerdown', stay, true);   // whatever is touched meanwhile, the side menu stays
  bindBoard();
  bindRail();
  bindPopup();
  bindMessages();
}
