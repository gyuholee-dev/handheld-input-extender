// SPDX-License-Identifier: GPL-3.0-only
// What is done: selecting an input, assigning an output, the controller's presses.
import { $, part } from './dom.js';
import { isStick, isTop } from './inputs.js';
import { ORIGINAL } from './names.js';
import { render } from './render.js';
import { state } from './state.js';

const SYSTEM = { Guide: 'Steam 메뉴가 열립니다 (원래 동작)', QuickAccess: '퀵메뉴가 열립니다 (원래 동작)' };
const ANSWER_TIME = 900;                 // how long what was assigned is shown, before the whole device again
const TOAST_TIME = 1600;

let answered = false;                    // assigned by a button: about to go back to the whole device
let backTimer = 0;
let toastTimer = 0;

export function toast(text) {
  $('.toast').textContent = text;
  $('.toast').classList.add('is-shown');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('.toast').classList.remove('is-shown'), TOAST_TIME);
}

/** whatever is pressed meanwhile, the side menu stays: no going back to the whole device */
export function stay() {
  answered = false;
  clearTimeout(backTimer);
}

export function select(id, fromBack = false) {
  stay();
  state.fromBack = fromBack;
  if (id) { state.view = 'buttons'; state.menu = false; }
  state.selected = id;
  state.listing = false;
  render();
}

/** what the selected input sends by default: for a stick direction, that direction itself */
export const defaultOf = (id) => (isStick(id) ? id : ORIGINAL[id]);

export function assign(value) {
  const { selected } = state;
  const changes = isStick(selected) ? state.directions : state.mapped;
  if (value === defaultOf(selected)) delete changes[selected];
  else changes[selected] = value;
  state.listing = false;
  render();
}

/** a button of the controller was pressed, or a stick pushed */
export function press(id) {
  if (id in SYSTEM) return toast(SYSTEM[id]);
  if (answered || !state.selected) return isStick(id) || part(id) ? select(id) : toast('트리거는 아직 그림에 없습니다');
  if (isStick(state.selected)) {
    const value = isStick(id) ? id : { LeftTrigger: 'LT', RightTrigger: 'RT' }[id];
    if (!value) return toast('스틱 방향에는 스틱과 트리거만 지정합니다');
    assign(value);
  } else {
    if (isStick(id)) return toast('버튼에는 스틱 방향을 지정할 수 없습니다');
    assign(ORIGINAL[id]);
  }
  // shown for a moment, then back to the whole device; a press meanwhile chooses at once
  answered = true;
  backTimer = setTimeout(() => select(null), ANSWER_TIME);
}

/** an input or the display was touched in the drawing; `way` chooses the direction of a stick or of the d-pad */
export function touchPart(name, onBack = false, way = 'up') {
  if (state.selected || state.view !== 'buttons') return;
  if (name === 'Screen') { state.view = 'touch'; state.menu = false; render(); }
  else if (name === 'LStick' || name === 'RStick') select(`${name[0]}:${way}`);
  else if (name === 'DPad') select(`DPad${way[0].toUpperCase()}${way.slice(1)}`);
  else select(name, onBack && !isTop(name));
}
