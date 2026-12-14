// SPDX-License-Identifier: GPL-3.0-only
// Where each direction of a stick goes, all analog. Pure.
import type { AnalogName, DirectionTarget, Profile, StickDirection, StickName } from '@/api/types';

export const DIRECTIONS: StickDirection[] = ['up', 'down', 'left', 'right'];

/** Where the direction goes: what is set for it, else the same direction of the stick's output. */
export function targetOf(profile: Profile, stick: StickName, direction: StickDirection): DirectionTarget {
  const analog = profile.analogs[stick];
  return analog?.directions?.[direction] ?? `${(analog?.output ?? stick) as StickName}:${direction}`;
}

/** Writes a stick's mapping into a draft; what is the same as without one is not kept. A stick sends analog values only, so
 *  buttons it had are taken away. */
function put(draft: Profile, stick: StickName, change: (analog: { output: AnalogName; sensitivity: number; directions: Partial<Record<StickDirection, DirectionTarget>> }) => void): void {
  const now = draft.analogs[stick];
  const next = { output: now?.output ?? stick, sensitivity: now?.sensitivity ?? 1, directions: { ...now?.directions } };
  change(next);
  for (const direction of DIRECTIONS) if (next.directions[direction] === `${next.output}:${direction}`) delete next.directions[direction];
  delete draft.analog_buttons[stick];
  if (next.output === stick && next.sensitivity === 1 && !Object.keys(next.directions).length) delete draft.analogs[stick];
  else draft.analogs[stick] = next;
}

/** `target` left out: back to the stick's own direction. */
export const setTarget = (draft: Profile, stick: StickName, direction: StickDirection, target: DirectionTarget = `${stick}:${direction}`) =>
  put(draft, stick, (analog) => { analog.directions[direction] = target; });

export const setSensitivity = (draft: Profile, stick: StickName, sensitivity: number) =>
  put(draft, stick, (analog) => { analog.sensitivity = sensitivity; });
