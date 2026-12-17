// SPDX-License-Identifier: GPL-3.0-only
// What the zoomed input shows: the four directions round a stick, and the side menu with what the input sends.
import { $, $$, setIcon } from './dom.js';
import { isStick, look } from './inputs.js';
import { DIRECTIONS, INPUTS, ORIGINAL } from './names.js';
import { state } from './state.js';

export function drawSlots() {
  const [stick, direction] = state.selected.split(':');
  for (const slot of $$('.slot')) {
    const key = `${stick}:${slot.dataset.dir}`;
    const target = look(state.directions[key] ?? key);
    slot.classList.toggle('is-on', slot.dataset.dir === direction);
    slot.classList.toggle('is-changed', key in state.directions);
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
