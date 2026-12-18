// SPDX-License-Identifier: GPL-3.0-only
// Telling the inputs apart, and what each is called.
import { $, part } from './dom.js';
import { DIRECTIONS, OUTPUTS } from './names.js';

/** a stick direction is 'L:up'; every other input is its name */
export const isStick = (id) => Boolean(id?.includes(':'));
/** the d-pad is one input of four directions, as a stick is; each of them is a button */
export const isDPad = (id) => Boolean(id?.startsWith('DPad'));
/** triggers, bumpers and the volume keys are shown from the top */
export const isTop = (id) => Boolean(id && !isStick(id) && /Trigger|Bumper|Volume/.test(id));
/** the paddles are shown from the back */
export const isRear = (id) => Boolean(id && !isStick(id) && !isTop(id) && part(id)?.closest('.face--back'));
/** the drawn shape of an input: on the top view for what is shown from there */
export const shape = (name) => (isTop(name) ? $(`[data-top="${name}"]`) : null) ?? part(name);

/** label and icon of an output or of a stick direction */
export function look(target) {
  if (!isStick(target)) return { label: OUTPUTS[target][0], icon: OUTPUTS[target][1] };
  const [stick, direction] = target.split(':');
  return { label: `${stick} ${DIRECTIONS[direction][1]}`, icon: `${stick === 'L' ? 'ls' : 'rs'}-${direction}` };
}
