// SPDX-License-Identifier: GPL-3.0-only
// What the zoomed input shows: the four directions round a stick, and the side menu with what the input sends.
import type { StickDirection } from '@/api/types';
import { INPUTS } from '@/lib/inputs';
import { DIRECTION_NAMES, ORIGINAL, isDPad, isStick, look } from './catalog';
import { $, $$, setIcon } from './dom';
import { state } from './state';

/** what a slot stands for: a direction of the zoomed stick, or a button of the d-pad */
export const slotId = (direction: string) => (isDPad(state.selected)
  ? `DPad${direction[0].toUpperCase()}${direction.slice(1)}` : `${state.selected![0]}:${direction}`);

export function drawSlots(): void {
  const dpad = isDPad(state.selected);
  for (const slot of $$('.slot')) {
    const id = slotId(slot.dataset.dir!);
    const target = look(dpad ? state.mapped[id] ?? ORIGINAL[id] : state.directions[id] ?? id);
    slot.classList.toggle('is-on', id === state.selected);
    slot.classList.toggle('is-changed', id in (dpad ? state.mapped : state.directions));
    setIcon($('.icon', slot), target.icon);
    $('.slot__target > span', slot).textContent = target.label;
  }
}

export function drawPanel(): void {
  const selected = state.selected!;
  const stick = isStick(selected);
  const from = stick ? look(selected) : { label: INPUTS[selected].label, icon: INPUTS[selected].icon };
  const changed = selected in (stick ? state.directions : state.mapped);
  const to = look(stick ? state.directions[selected] ?? selected : state.mapped[selected] ?? ORIGINAL[selected]);
  const [side, direction] = selected.split(':');

  $('.panel').classList.toggle('stick', stick);
  $('.panel .sheet__title').textContent = stick ? `${side} Stick ${DIRECTION_NAMES[direction as StickDirection][0]}` : from.label;
  $$('.panel__from-icon').forEach((icon) => setIcon(icon, from.icon));
  $('.mapping__from').textContent = from.label;
  if (to.icon) setIcon($('.mapping__to-icon'), to.icon);
  else $('.mapping__to-icon').textContent = '–';
  $('.mapping__to').textContent = to.label;
  $('.mapping__target').classList.toggle('is-changed', changed);
  if (stick) {
    const sensitivity = state.sliding?.stick[0] === side ? state.sliding.value : state.sensitivity[side as 'L' | 'R'];
    $<HTMLInputElement>('.sensitivity input').value = String(sensitivity);
    $('.sensitivity output').textContent = sensitivity.toFixed(1);
  }
}
