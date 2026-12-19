// SPDX-License-Identifier: GPL-3.0-only
// What an input of a profile (or of one of its layers) sends, and changing it. Pure: the screens ask the questions.
import type { Output, Profile } from '@/api/types';
import { FRONT, ORIGINAL, REQUIRED, type Required } from './inputs';
import { scopeOf } from './profiles';

const TRIGGERS = ['LeftTrigger', 'RightTrigger'] as const;

/** What a mapping is of. */
export type InputRef =
  | { kind: 'button'; source: string }
  | { kind: 'wheel'; input: 'up' | 'down' | 'click' }
  | { kind: 'direction'; analog: 'LeftStick' | 'RightStick' | 'LeftTrigger' | 'RightTrigger'; direction: 'up' | 'down' | 'left' | 'right' | 'pull' }
  | { kind: 'region'; id: string };

/** A trigger as a button is the trigger used as buttons. */
export const refOfButton = (source: string): InputRef =>
  (TRIGGERS as readonly string[]).includes(source)
    ? { kind: 'direction', analog: source as (typeof TRIGGERS)[number], direction: 'pull' }
    : { kind: 'button', source };

/** The mapping itself; undefined when there is none. */
export function mappingOf(profile: Profile, layer: string | null, ref: InputRef): Output[] | undefined {
  const scope = scopeOf(profile, layer);
  if (ref.kind === 'button') return scope.buttons[ref.source];
  if (ref.kind === 'wheel') return scope.wheel[ref.input];
  if (ref.kind === 'direction') return scope.analog_buttons[ref.analog]?.outputs[ref.direction];
  const region = profile.regions.find((r) => r.id === ref.id);
  return region?.type === 'button' ? region.outputs : undefined;
}

/** Puts a mapping into a draft; no outputs removes it (a layer then follows the profile). */
export function setMapping(draft: Profile, layer: string | null, ref: InputRef, outputs: Output[] | undefined): void {
  const scope = scopeOf(draft, layer);
  const put = <K extends string>(into: Partial<Record<K, Output[]>>, key: K) => {
    if (outputs?.length) into[key] = outputs;
    else delete into[key];
  };
  if (ref.kind === 'button') put(scope.buttons, ref.source);
  else if (ref.kind === 'wheel') put(scope.wheel, ref.input);
  else if (ref.kind === 'direction') {
    // a layer replaces an input's buttons as a whole, so it starts from the profile's: the other directions stay
    const value = scope.analog_buttons[ref.analog] ?? structuredClone(draft.analog_buttons[ref.analog]) ?? { threshold: 0.5, outputs: {} };
    put(value.outputs, ref.direction);
    if (Object.keys(value.outputs).length) scope.analog_buttons[ref.analog] = value;
    else delete scope.analog_buttons[ref.analog];
  } else {
    const region = draft.regions.find((r) => r.id === ref.id);
    if (region?.type === 'button' && outputs?.length) region.outputs = outputs;
  }
}

/** The front buttons of the profile that send this function. A button that holds a layer does nothing else. */
export function holdersOf(profile: Profile, name: Required): string[] {
  return FRONT.filter((source) => {
    if (profile.layers.some((layer) => layer.hold === source)) return false;
    const outputs = profile.buttons[source] ?? (ORIGINAL[source] ? [ORIGINAL[source]] : []);
    return outputs.some((o) => o.type === 'gamepad' && o.key === name);
  });
}

/** The function the change would take from the last front button that has it. */
export function lost(profile: Profile, source: string, outputs: Output[] | undefined): Required | undefined {
  const next = structuredClone(profile);
  setMapping(next, null, { kind: 'button', source }, outputs);
  return REQUIRED.find((name) => holdersOf(profile, name).length > 0 && holdersOf(next, name).length === 0);
}
