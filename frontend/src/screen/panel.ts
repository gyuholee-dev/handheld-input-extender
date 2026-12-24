// SPDX-License-Identifier: GPL-3.0-only
// What the zoomed input shows: the four directions round a stick, and the side menu with what the input sends.
import type { StickDirection } from '@/api/types';
import { INPUTS } from '@/lib/inputs';
import { DIRECTION_NAMES, ORIGINAL, isDPad, isStick, look, slotsOf, type Way } from './catalog';
import { $, $$, paintSlider, setIcon } from './dom';
import { state } from './state';

/** the blocks round the zoomed input */
export function drawSlots(): void {
  const selected = state.selected!;
  const around = slotsOf(selected)!;
  for (const slot of $$('.slot')) {
    const way = slot.dataset.dir as Way;
    const id = around[way];
    slot.hidden = !id;
    if (!id) continue;
    const stick = isStick(id);      // the click of a stick is a button
    const target = look(stick ? state.directions[id] ?? id : state.mapped[id] ?? ORIGINAL[id]);
    slot.classList.toggle('is-on', id === selected);
    slot.classList.toggle('is-changed', id in (stick ? state.directions : state.mapped));
    // a way of a stick or of the d-pad says where it is, a button of a group its name (the click of a stick is written in the page)
    if (way !== 'center') $(':scope > span:first-child', slot).textContent = stick || isDPad(id) ? DIRECTION_NAMES[way][0] : INPUTS[id].label;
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
  else {
    setIcon($('.mapping__to-icon'), '');
    $('.mapping__to-icon').textContent = '–';
  }
  $('.mapping__to').textContent = to.label;
  $('.mapping__target').classList.toggle('is-changed', changed);
  if (stick) {
    const sensitivity = state.sliding?.stick[0] === side ? state.sliding.value : state.sensitivity[side as 'L' | 'R'];
    const slider = $<HTMLInputElement>('.sensitivity input');
    slider.value = String(sensitivity);
    paintSlider(slider);
    $('.sensitivity output').textContent = sensitivity.toFixed(1);
  }
}
