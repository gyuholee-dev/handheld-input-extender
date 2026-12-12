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
  RightPaddle1: pad('R4'), RightPaddle2: pad('R5'), LeftStickTouch: pad('L3_TOUCH'), RightStickTouch: pad('R3_TOUCH'),
};

/** The icon of each output that has one: by kind (the keyboard has none), then key. */
const OUTPUT_ICONS: Record<string, Record<string, string>> = {
  gamepad: {
    A: 'a', B: 'b', X: 'x', Y: 'y', LB: 'lb', RB: 'rb', LT: 'lt', RT: 'rt', VIEW: 'view', MENU: 'menu', GUIDE: 'steam-button',
    QUICK: 'quick-menu', SCREENSHOT: 'screenshot', KEYBOARD: 'virtual-keyboard', SCREEN_READER: 'screen-reader', MAGNIFIER: 'magnifier',
    TIMELINE_MARKER: 'timeline-marker', RECORD: 'record', CLIP: 'clip', FORCE_QUIT: 'force-quit', L3: 'ls', R3: 'rs',
    L3_TOUCH: 'ls-touch', R3_TOUCH: 'rs-touch', DPAD_UP: 'dpad-up', DPAD_DOWN: 'dpad-down', DPAD_LEFT: 'dpad-left', DPAD_RIGHT: 'dpad-right',
    LS_UP: 'ls-up', LS_DOWN: 'ls-down', LS_LEFT: 'ls-left', LS_RIGHT: 'ls-right',
    RS_UP: 'rs-up', RS_DOWN: 'rs-down', RS_LEFT: 'rs-left', RS_RIGHT: 'rs-right', L4: 'l4', R4: 'r4', L5: 'l5', R5: 'r5',
  },
  mouse: {
    Left: 'mouse-left', Right: 'mouse-right', Middle: 'mouse-middle', Extra1: 'mouse-side1', Extra2: 'mouse-side2',
    WheelUp: 'wheel-up', WheelDown: 'wheel-down',
  },
  system: { VolumeUp: 'volume-up', VolumeDown: 'volume-down', BrightnessUp: 'brightness-up', BrightnessDown: 'brightness-down' },
  app: { TOUCH_TOGGLE: 'touch', OVERLAY_TOGGLE: 'overlay', NEXT_PROFILE: 'profile-next', PREV_PROFILE: 'profile-prev' },
};

export const outputIcon = (type: string, key: string | null): string | undefined => (key ? OUTPUT_ICONS[type]?.[key] : undefined);

/** The buttons on the front: the Steam button and the quick menu must stay on one of them. */
export const FRONT = [
  'South', 'East', 'North', 'West', 'DPadUp', 'DPadDown', 'DPadLeft', 'DPadRight', 'LeftBumper', 'RightBumper', 'LeftStick', 'RightStick',
  'Select', 'Start', 'Guide', 'QuickAccess', 'QuickAccess2', 'Keyboard',
];
export const REQUIRED = ['GUIDE', 'QUICK'] as const;
export type Required = (typeof REQUIRED)[number];
