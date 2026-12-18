// SPDX-License-Identifier: GPL-3.0-only
// What the zoomed input shows: the four directions round a stick, and the side menu with what the input sends.
import { $, $$, setIcon } from './dom.js';
import { isDPad, isStick, look } from './inputs.js';
import { DIRECTIONS, INPUTS, ORIGINAL } from './names.js';
import { state } from './state.js';

/** what a slot stands for: a direction of the zoomed stick, or a button of the d-pad */
export const slotId = (direction) => (isDPad(state.selected) ? `DPad${direction[0].toUpperCase()}${direction.slice(1)}` : `${state.selected[0]}:${direction}`);

export function drawSlots() {
  const dpad = isDPad(state.selected);
  for (const slot of $$('.slot')) {
    const id = slotId(slot.dataset.dir);
    const changes = dpad ? state.mapped : state.directions;
    const target = look(changes[id] ?? (dpad ? ORIGINAL[id] : id));
    slot.classList.toggle('is-on', id === state.selected);
    slot.classList.toggle('is-changed', id in changes);
    setIcon($('.icon', slot), target.icon);
    $('.slot__target > span', slot).textContent = target.label;
  }
}

export function drawPanel() {
  const { selected } = state;
  const stick = isStick(selected);
  const from = stick ? look(selected) : { label: INPUTS[selected][0], icon: INPUTS[selected][1] };
  const changed = selected in (stick ? state.directions : state.mapped);
  const to = look(stick ? state.directions[selected] ?? selected : state.mapped[selected] ?? ORIGINAL[selected]);
  const [side, direction] = selected.split(':');

  $('.panel').classList.toggle('stick', stick);
  $('.panel .sheet__title').textContent = stick ? `${side} Stick ${DIRECTIONS[direction][0]}` : from.label;
  $$('.panel__from-icon').forEach((icon) => setIcon(icon, from.icon));
  $('.mapping__from').textContent = from.label;
  if (to.icon) setIcon($('.mapping__to-icon'), to.icon);
  else $('.mapping__to-icon').textContent = '–';
  $('.mapping__to').textContent = to.label;
  $('.mapping__target').classList.toggle('is-changed', changed);
  if (stick) {
    $('.sensitivity input').value = state.sensitivity[side];
    $('.sensitivity output').textContent = state.sensitivity[side].toFixed(1);
  }
}
