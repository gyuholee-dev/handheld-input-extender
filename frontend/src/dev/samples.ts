// SPDX-License-Identifier: GPL-3.0-only
// Development only: profiles with something mapped on every input of a face, to see the screen full. They are real profiles
// of the device, made from the development page; one that is there already (by its name) is left as it is.
import type { Output, Profile } from '@/api/types';
import { ORIGINAL } from '@/lib/inputs';

const FACES = {
  front: ['South', 'East', 'North', 'West', 'DPadUp', 'DPadDown', 'DPadLeft', 'DPadRight', 'LeftStick', 'RightStick', 'Select', 'Start', 'QuickAccess2', 'Keyboard'],
  back: ['LeftPaddle1', 'LeftPaddle2', 'RightPaddle1', 'RightPaddle2', 'LeftStickTouch', 'RightStickTouch'],
  top: ['LeftBumper', 'RightBumper', 'LeftTrigger', 'RightTrigger', 'VolumeDown', 'VolumeUp'],
};
type Face = keyof typeof FACES;

const SAMPLES: [string, Face[]][] = [['전부 지정', ['front', 'back', 'top']], ['앞면 지정', ['front']], ['뒷면 지정', ['back']], ['윗면 지정', ['top']]];

const pad = (key: string): Output => ({ type: 'gamepad', key });
// given out in turn, never the one the input sends already
const OUTPUTS = [
  'A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'DPAD_UP', 'DPAD_DOWN', 'DPAD_LEFT', 'DPAD_RIGHT', 'L3', 'R3', 'VIEW', 'MENU',
  'SCREENSHOT', 'KEYBOARD', 'L4', 'L5', 'R4', 'R5', 'L3_TOUCH', 'R3_TOUCH', 'RECORD', 'CLIP', 'MAGNIFIER', 'SCREEN_READER',
  'FORCE_QUIT', 'TIMELINE_MARKER',
];

function body(name: string, faces: Face[]) {
  let next = 0;
  const pick = (input: string): Output[] => {
    let key = OUTPUTS[next++ % OUTPUTS.length]!;
    if (key === ORIGINAL[input]?.key) key = OUTPUTS[next++ % OUTPUTS.length]!;
    return [pad(key)];
  };
  const buttons: Record<string, Output[]> = {};
  const analog_buttons: Record<string, unknown> = {};
  for (const input of faces.flatMap((face) => FACES[face])) {
    if (input.endsWith('Trigger')) analog_buttons[input] = { threshold: 0.5, outputs: { pull: pick(input) } };
    else buttons[input] = pick(input);
  }
  const analogs: Record<string, unknown> = {};
  if (faces.includes('front')) {
    // the Steam button and the quick menu change places: both have to stay on a front button
    Object.assign(buttons, { Guide: [pad('QUICK')], QuickAccess: [pad('GUIDE')] });
    analogs.LeftStick = { output: 'LeftStick', directions: { up: 'RightTrigger', down: 'LeftTrigger', left: 'none', right: 'RightStick:right' } };
    analogs.RightStick = { output: 'RightStick', directions: { up: 'LeftStick:up', down: 'LeftStick:down', left: 'LeftStick:left', right: 'none' } };
  }
  return { name, buttons, analogs, analog_buttons };
}

/** makes the sample profiles that are not there; returns how many were made */
export async function addSamples(): Promise<number> {
  const names = new Set((await (await fetch('/api/profiles')).json() as Profile[]).map((profile) => profile.name));
  const missing = SAMPLES.filter(([name]) => !names.has(name));
  for (const [name, faces] of missing) {
    const answer = await fetch('/api/profiles', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body(name, faces)) });
    if (!answer.ok) throw new Error(`${name}: ${answer.status} ${await answer.text()}`);
  }
  return missing.length;
}
