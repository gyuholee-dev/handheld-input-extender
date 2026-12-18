// SPDX-License-Identifier: GPL-3.0-only
// What the screen shows: the view, the selected input, and the profiles with what is mapped in them.
import { DIRECTIONS, ORIGINAL, OUTPUTS } from './names.js';

// the sample profiles that have something mapped on each face (every output but "none", in turn, never the one the input sends already)
const FACE_INPUTS = {
  front: ['South', 'East', 'North', 'West', 'DPadUp', 'DPadDown', 'DPadLeft', 'DPadRight', 'LeftStick', 'RightStick', 'Select', 'Start', 'Guide', 'QuickAccess', 'QuickAccess2', 'Keyboard'],
  back: ['LeftPaddle1', 'LeftPaddle2', 'RightPaddle1', 'RightPaddle2', 'LeftStickTouch', 'RightStickTouch'],
  top: ['LeftBumper', 'RightBumper', 'LeftTrigger', 'RightTrigger', 'VolumeDown', 'VolumeUp'],
};
const STICK_DIRECTIONS = ['L', 'R'].flatMap((stick) => Object.keys(DIRECTIONS).map((direction) => `${stick}:${direction}`));

function sampleProfile(name, faces) {
  const outputs = Object.keys(OUTPUTS).filter((output) => output !== 'NONE');
  let next = 0;
  const pick = (original) => {
    let output = outputs[next++ % outputs.length];
    if (output === original) output = outputs[next++ % outputs.length];
    return output;
  };
  const mapped = {};
  const directions = {};
  for (const input of faces.flatMap((face) => FACE_INPUTS[face])) mapped[input] = pick(ORIGINAL[input]);
  if (faces.includes('front')) for (const direction of STICK_DIRECTIONS) directions[direction] = pick();
  return { name, mapped, directions };
}

export const state = {
  view: 'buttons',
  selected: null,                        // an input, or 'L:up' for a stick direction
  fromBack: false,                       // the selected input was touched on the back view, though it is on the front too (a side button)
  listing: false,                        // the side menu shows the list of outputs
  pressing: false,                       // the controller's buttons are the input to map, not moving about
  menu: false,                           // the rail is open as the list of profiles
  profile: 0,                            // the selected one is in use and shown
  profiles: [
    { name: '새 프로필', mapped: {}, directions: {} },
    { name: 'FPS 게임', mapped: { RightPaddle1: 'RB', RightPaddle2: 'LB', LeftStickTouch: 'REC' }, directions: { 'R:up': 'RT' } },
    { name: '레이싱', mapped: { LeftPaddle1: 'LT', LeftPaddle2: 'RT' }, directions: {} },
    sampleProfile('전부 지정', ['front', 'back', 'top']),
    sampleProfile('앞면 지정', ['front']),
    sampleProfile('뒷면 지정', ['back']),
    sampleProfile('윗면 지정', ['top']),
  ],
  get mapped() { return this.profiles[this.profile].mapped; },
  get directions() { return this.profiles[this.profile].directions; },
  sensitivity: { L: 1, R: 1 },
};
