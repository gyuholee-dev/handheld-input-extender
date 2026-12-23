// SPDX-License-Identifier: GPL-3.0-only
// The inputs and outputs as the screen says them: telling inputs apart, and the label and icons of what is sent. An output
// of the daemon that the screen offers has a short code (data-out in screen.html); one it does not offer is named by the
// daemon's catalog.
import type { Output, StickDirection, StickName } from '@/api/types';
import { ORIGINAL as PADS, outputIcon } from '@/lib/inputs';
import { outputLabel } from '@/lib/outputs';
import { useAppStore } from '@/stores/appStore';
import { $, part } from './dom';

/** label and icon of each code */
const OUTPUTS = {
  A: ['A', 'a'], B: ['B', 'b'], X: ['X', 'x'], Y: ['Y', 'y'], LB: ['LB', 'lb'], RB: ['RB', 'rb'], LT: ['LT', 'lt'], RT: ['RT', 'rt'],
  UP: ['방향키 ↑', 'dpad-up'], DOWN: ['방향키 ↓', 'dpad-down'], LEFT: ['방향키 ←', 'dpad-left'], RIGHT: ['방향키 →', 'dpad-right'],
  LS: ['LS', 'ls'], RS: ['RS', 'rs'], VIEW: ['View', 'view'], MENU: ['Menu', 'menu'], GUIDE: ['Steam', 'steam-button'],
  QUICK: ['퀵메뉴', 'quick-menu'], SHOT: ['스크린샷', 'screenshot'], KBD: ['화상 키보드', 'virtual-keyboard'],
  L4: ['L4', 'l4'], L5: ['L5', 'l5'], R4: ['R4', 'r4'], R5: ['R5', 'r5'], L3T: ['L 터치', 'ls-touch'], R3T: ['R 터치', 'rs-touch'],
  REC: ['녹화', 'record'], CLIP: ['클립', 'clip'], MAG: ['돋보기', 'magnifier'], READ: ['화면 읽기', 'screen-reader'],
  VOLDOWN: ['Vol −', 'volume-down'], VOLUP: ['Vol +', 'volume-up'],
  QUIT: ['강제 종료', 'force-quit'], MARK: ['타임라인 표시', 'timeline-marker'], NONE: ['없음', ''],
} as const;
export type Code = keyof typeof OUTPUTS;

/** the codes the daemon spells otherwise */
const KEYS: Partial<Record<Code, string>> = {
  UP: 'DPAD_UP', DOWN: 'DPAD_DOWN', LEFT: 'DPAD_LEFT', RIGHT: 'DPAD_RIGHT', LS: 'L3', RS: 'R3', SHOT: 'SCREENSHOT', KBD: 'KEYBOARD',
  L3T: 'L3_TOUCH', R3T: 'R3_TOUCH', REC: 'RECORD', MAG: 'MAGNIFIER', READ: 'SCREEN_READER', QUIT: 'FORCE_QUIT', MARK: 'TIMELINE_MARKER',
};

export function outputOf(code: Code): Output {
  if (code === 'NONE') return { type: 'none', key: null };
  if (code === 'VOLDOWN') return { type: 'system', key: 'VolumeDown' };
  if (code === 'VOLUP') return { type: 'system', key: 'VolumeUp' };
  return { type: 'gamepad', key: KEYS[code] ?? code };
}

const id = ({ type, key }: Output) => `${type}:${key}`;
const CODES = new Map((Object.keys(OUTPUTS) as Code[]).map((code) => [id(outputOf(code)), code]));

/** what an input sends when nothing is mapped to it */
export const ORIGINAL: Record<string, Output[]> = {
  ...Object.fromEntries(Object.entries(PADS).map(([name, output]) => [name, [output]])),
  VolumeDown: [outputOf('VOLDOWN')], VolumeUp: [outputOf('VOLUP')],
};
export const originalCode = (input: string): Code | undefined => (ORIGINAL[input] ? CODES.get(id(ORIGINAL[input][0])) : undefined);
export const sameOutputs = (a: Output[] | undefined, b: Output[] | undefined) => JSON.stringify(a?.map(id)) === JSON.stringify(b?.map(id));

export const DIRECTION_NAMES: Record<StickDirection, [string, string]> = { up: ['위', '↑'], down: ['아래', '↓'], left: ['왼쪽', '←'], right: ['오른쪽', '→'] };

/** a stick direction is 'L:up'; every other input is its name */
export const isStick = (input: string | null | undefined): boolean => !!input?.includes(':');
/** the d-pad is one input of four directions, as a stick is; each of them is a button */
export const isDPad = (input: string | null | undefined): boolean => !!input?.startsWith('DPad');
/** the sides a stick direction starts with, and the sticks they are */
export const STICKS: Record<string, StickName> = { L: 'LeftStick', R: 'RightStick' };
/** the drawn part of a stick, its hole and head together */
export const stickPart = (side: string) => `${side}Stick`;
/** the input that way of a part with directions (a stick, the d-pad); any other part is the input itself */
export function inputAt(part: string, way: string): string {
  if (part === 'LStick' || part === 'RStick') return `${part[0]}:${way}`;
  return part === 'DPad' ? `DPad${way[0].toUpperCase()}${way.slice(1)}` : part;
}
/** which way of the d-pad an input of it is */
export const dpadWay = (input: string) => input.slice(4).toLowerCase() as StickDirection;
/** what stands round a zoomed input, each at its side; a stick has its click in the middle */
export type Way = StickDirection | 'center';
export type Slots = Partial<Record<Way, string>>;
/** the side of the stick an input is of: a direction of it, or its click */
export const stickOf = (input: string): 'L' | 'R' | null => (isStick(input) || /^(Left|Right)Stick$/.test(input) ? input[0] as 'L' | 'R' : null);
/** the buttons that stand together on the device, each where it is as seen on the face they are zoomed into from */
const GROUPS: Slots[] = [
  { up: 'West', left: 'North', right: 'East', down: 'South' },
  { up: 'DPadUp', left: 'DPadLeft', right: 'DPadRight', down: 'DPadDown' },
  { up: 'Guide', down: 'Select' }, { up: 'QuickAccess', down: 'Start' }, { up: 'Keyboard', down: 'QuickAccess2' },
  { up: 'LeftTrigger', down: 'LeftBumper' }, { up: 'RightTrigger', down: 'RightBumper' },
  { left: 'VolumeDown', right: 'VolumeUp' },
  { up: 'LeftStickTouch', down: 'RightStickTouch' },
  { up: 'LeftPaddle1', down: 'LeftPaddle2' }, { left: 'RightPaddle2', right: 'RightPaddle1' },
];
/** the directions and the click of a stick, or the group a button stands in; none for a button on its own */
export function slotsOf(input: string | null | undefined): Slots | null {
  if (!input) return null;
  const side = stickOf(input);
  if (side) {
    return { up: `${side}:up`, left: `${side}:left`, right: `${side}:right`, down: `${side}:down`, center: STICKS[side] };
  }
  return GROUPS.find((group) => Object.values(group).includes(input)) ?? null;
}
/** triggers, bumpers and the volume keys are shown from the top */
export const isTop = (input: string | null | undefined): boolean => !!input && !isStick(input) && /Trigger|Bumper|Volume/.test(input);
/** the paddles are shown from the back */
export const isRear = (input: string | null | undefined): boolean => !!input && !isStick(input) && !isTop(input) && !!part(input)?.closest('.face--back');
/** the drawn shape of an input: on the top view for what is shown from there */
export const shape = (name: string): SVGGeometryElement => (isTop(name) ? $<SVGGeometryElement>(`[data-top="${name}"]`) : null) ?? part(name)!;

export interface Look { label: string; icon: string; icons: string[] }

/** label and icons of what is sent: the outputs of a button (a list), or where a stick direction goes ('L:up', 'LT', 'NONE') */
export function look(target: string | Output[]): Look {
  if (typeof target === 'string' && isStick(target)) {
    const [stick, direction] = target.split(':');
    const icon = `${stick === 'L' ? 'ls' : 'rs'}-${direction}`;
    return { label: `${stick} ${DIRECTION_NAMES[direction as StickDirection][1]}`, icon, icons: [icon] };
  }
  const list: (readonly [string, string])[] = typeof target === 'string' ? [OUTPUTS[target as Code]] : target.map((output) => {
    const code = CODES.get(id(output));
    if (code) return OUTPUTS[code];
    const catalog = useAppStore.getState().info?.outputs;
    return [catalog ? outputLabel(output, catalog) : output.key ?? '', outputIcon(output.type, output.key) ?? ''];
  });
  // an output with no icon is said in words
  const icons = list.every(([, icon]) => icon) ? list.map(([, icon]) => icon) : [];
  return { label: list.map(([label]) => label).join(' + '), icon: icons[0] ?? '', icons };
}
