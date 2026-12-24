// SPDX-License-Identifier: GPL-3.0-only
// What the screen shows: the view and the selected input (kept here), and the profiles with what is mapped in them (the
// daemon's, held by the app's store). A stick direction is 'L:up'; where it goes is another one, 'LT', 'RT' or 'NONE'.
import { PASSTHROUGH_ID, type DirectionTarget, type Output, type StickDirection, type StickName } from '@/api/types';
import { lost, mappingOf, refOfButton, setMapping } from '@/lib/assign';
import { INPUTS, type Required } from '@/lib/inputs';
import { DIRECTIONS, setSensitivity, setTarget, targetOf } from '@/lib/sticks';
import { currentProfile, useAppStore } from '@/stores/appStore';
import { ORIGINAL, STICKS, sameOutputs } from './catalog';

export type View = 'buttons' | 'touch' | 'gyro' | 'ext';
export type Face = 'front' | 'back' | 'top';
export type Side = 'up' | 'down' | 'left' | 'right';

/** the face each arrow turns the device to, each in a ring: up and down through the three (there is no lower face, no drawing),
 *  down the reverse of up; left and right between the front and the back, and from the top to the back */
export const TURNS: Record<Face, Record<Side, Face>> = {
  front: { up: 'top', down: 'back', left: 'back', right: 'back' },
  back: { up: 'front', down: 'top', left: 'front', right: 'front' },
  top: { up: 'back', down: 'front', left: 'back', right: 'back' },
};

const TRIGGERS: Record<string, DirectionTarget> = { LT: 'LeftTrigger', RT: 'RightTrigger' };
const REQUIRED_NAMES: Record<Required, string> = { GUIDE: 'Steam 버튼', QUICK: '퀵메뉴' };

const current = () => currentProfile(useAppStore.getState());

/** where a direction goes, in the screen's words */
function short(target: DirectionTarget): string {
  if (target === 'none') return 'NONE';
  const trigger = Object.keys(TRIGGERS).find((name) => TRIGGERS[name] === target);
  if (trigger) return trigger;
  const [stick, direction] = target.split(':');
  return `${stick[0]}:${direction}`;
}

const long = (code: string): DirectionTarget => {
  if (code === 'NONE') return 'none';
  if (code in TRIGGERS) return TRIGGERS[code];
  const [side, direction] = code.split(':');
  return `${STICKS[side]}:${direction as StickDirection}`;
};

export const state = {
  view: 'buttons' as View,
  selected: null as string | null,                     // an input, or 'L:up' for a stick direction
  fromBack: false,                       // the selected input was touched on the back view, though it is on the front too (a side button)
  listing: false,                        // the side menu shows the list of outputs
  pressing: false,                       // the controller's buttons are the input to map, not moving about
  menu: false,                           // the rail is open as the list of profiles
  face: 'front' as Face,                  // the face shown while no input is zoomed into
  touched: false,                        // the screen was last worked by touch
  sliding: null as { stick: string; value: number } | null,   // a sensitivity being moved, not saved yet
  get profiles() { return useAppStore.getState().profiles; },
  get profile() { return this.profiles.findIndex((profile) => profile === current()); },   // the one shown
  get name() { return current()?.name ?? ''; },
  get readonly() { return current()?.id === PASSTHROUGH_ID; },
  /** the inputs that do something else than by themselves, each with its outputs */
  get mapped(): Record<string, Output[]> {
    const profile = current();
    if (!profile) return {};
    return Object.fromEntries(Object.keys(INPUTS).flatMap((input) => {
      const outputs = mappingOf(profile, null, refOfButton(input));
      return outputs ? [[input, outputs] as const] : [];
    }));
  },
  /** the stick directions that go elsewhere */
  get directions(): Record<string, string> {
    const profile = current();
    if (!profile) return {};
    return Object.fromEntries(Object.entries(STICKS).flatMap(([side, stick]) => DIRECTIONS
      .map((way) => [`${side}:${way}`, short(targetOf(profile, stick, way))])
      .filter(([id, target]) => id !== target)));
  },
  get sensitivity() {
    const of = (stick: StickName) => current()?.analogs[stick]?.sensitivity ?? 1;
    return { L: of('LeftStick'), R: of('RightStick') };
  },
};

/** puts the outputs on a button (none given: what it does by itself). Refused, with the name of what would be gone, when it
 *  is the last front button with the Steam button or the quick menu. */
export function setButton(input: string, outputs: Output[] | undefined): string | undefined {
  const profile = current();
  if (!profile) return undefined;
  const next = sameOutputs(outputs, ORIGINAL[input]) ? undefined : outputs;
  const ref = refOfButton(input);
  const taken = ref.kind === 'button' ? lost(profile, ref.source, next) : undefined;
  if (taken) return REQUIRED_NAMES[taken];
  useAppStore.getState().edit((draft) => {
    // a button that holds a layer does nothing else (the daemon refuses both): giving it something takes the layer away
    if (ref.kind === 'button') draft.layers = draft.layers.filter((layer) => layer.hold !== ref.source);
    setMapping(draft, null, ref, next);
  });
  return undefined;
}

export function setDirection(id: string, target: string): void {
  const [side, way] = id.split(':');
  useAppStore.getState().edit((draft) => setTarget(draft, STICKS[side], way as StickDirection, long(target)));
}

export function setStickSensitivity(id: string, value: number): void {
  useAppStore.getState().edit((draft) => setSensitivity(draft, STICKS[id[0]], value));
}

/** the chosen profile is the one shown, and in use */
export function useProfile(id: string): void {
  useAppStore.getState().show(id);
  void useAppStore.getState().activate(id);
}
