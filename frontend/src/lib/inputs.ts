// SPDX-License-Identifier: GPL-3.0-only
// The inputs of the device as the screens name and draw them. Button names are English in every language.
import type { Output } from '@/api/types';

interface Look { label: string; icon: string }

export const INPUTS: Record<string, Look> = {
  South: { label: 'A', icon: 'a' }, East: { label: 'B', icon: 'b' }, North: { label: 'X', icon: 'x' }, West: { label: 'Y', icon: 'y' },
  LeftBumper: { label: 'LB', icon: 'lb' }, RightBumper: { label: 'RB', icon: 'rb' },
  LeftTrigger: { label: 'LT', icon: 'lt' }, RightTrigger: { label: 'RT', icon: 'rt' },
  DPadUp: { label: 'D-pad ↑', icon: 'dpad-up' }, DPadDown: { label: 'D-pad ↓', icon: 'dpad-down' },
  DPadLeft: { label: 'D-pad ←', icon: 'dpad-left' }, DPadRight: { label: 'D-pad →', icon: 'dpad-right' },
  LeftStick: { label: 'LS', icon: 'ls' }, RightStick: { label: 'RS', icon: 'rs' },
  Select: { label: 'View', icon: 'view' }, Start: { label: 'Menu', icon: 'menu' },
  Guide: { label: 'Legion L', icon: 'legion-l' }, QuickAccess: { label: 'Legion R', icon: 'legion-r' },
  QuickAccess2: { label: 'Page', icon: 'page' }, Keyboard: { label: 'Desktop', icon: 'desktop' },
  VolumeUp: { label: 'Vol +', icon: 'volume-up' }, VolumeDown: { label: 'Vol −', icon: 'volume-down' },
  LeftPaddle1: { label: 'Y1', icon: 'y1' }, LeftPaddle2: { label: 'Y2', icon: 'y2' }, RightPaddle1: { label: 'Y3', icon: 'y3' },
  RightPaddle2: { label: 'M3', icon: 'm3' }, LeftStickTouch: { label: 'M1', icon: 'm1' }, RightStickTouch: { label: 'M2', icon: 'm2' },
};

const pad = (key: string): Output => ({ type: 'gamepad', key });

/** What a button sends when nothing is mapped to it (undefined: nothing a game would see, or an output of its own). */
export const ORIGINAL: Record<string, Output> = {
  South: pad('A'), East: pad('B'), North: pad('X'), West: pad('Y'), LeftBumper: pad('LB'), RightBumper: pad('RB'),
  LeftTrigger: pad('LT'), RightTrigger: pad('RT'), DPadUp: pad('DPAD_UP'), DPadDown: pad('DPAD_DOWN'), DPadLeft: pad('DPAD_LEFT'),
  DPadRight: pad('DPAD_RIGHT'), LeftStick: pad('L3'), RightStick: pad('R3'), Select: pad('VIEW'), Start: pad('MENU'), Guide: pad('GUIDE'),
  QuickAccess: pad('QUICK'), QuickAccess2: pad('SCREENSHOT'), Keyboard: pad('KEYBOARD'), LeftPaddle1: pad('L4'), LeftPaddle2: pad('L5'),
  RightPaddle1: pad('R4'), RightPaddle2: pad('R5'),
};

/** The icon of an output that has one. */
export const OUTPUT_ICONS: Record<string, string> = {
  A: 'a', B: 'b', X: 'x', Y: 'y', LB: 'lb', RB: 'rb', LT: 'lt', RT: 'rt', VIEW: 'view', MENU: 'menu', GUIDE: 'steam-button',
  QUICK: 'quick-menu', SCREENSHOT: 'screenshot', KEYBOARD: 'virtual-keyboard', L3: 'ls', R3: 'rs', DPAD_UP: 'dpad-up',
  DPAD_DOWN: 'dpad-down', DPAD_LEFT: 'dpad-left', DPAD_RIGHT: 'dpad-right',
};

/** The buttons on the front: the Steam button and the quick menu must stay on one of them. */
export const FRONT = [
  'South', 'East', 'North', 'West', 'DPadUp', 'DPadDown', 'DPadLeft', 'DPadRight', 'LeftBumper', 'RightBumper', 'LeftStick', 'RightStick',
  'Select', 'Start', 'Guide', 'QuickAccess', 'QuickAccess2', 'Keyboard',
];
export const REQUIRED = ['GUIDE', 'QUICK'] as const;
export type Required = (typeof REQUIRED)[number];
