// SPDX-License-Identifier: GPL-3.0-only
// The controller picture of the Legion Go 2 (viewBox 880 x 300): which button is written where, and the point of the body it names.
// A button of the device that is not listed here is left out of the picture.
export interface Spot { source: string; side: 'left' | 'right'; at: [number, number] }

export const SPOTS: Spot[] = [
  { source: 'LeftTrigger', side: 'left', at: [300, 34] },
  { source: 'LeftBumper', side: 'left', at: [300, 50] },
  { source: 'LeftStick', side: 'left', at: [300, 105] },
  { source: 'DPadUp', side: 'left', at: [350, 195] },
  { source: 'Select', side: 'left', at: [410, 120] },
  { source: 'LeftPaddle1', side: 'left', at: [235, 215] },
  { source: 'LeftPaddle2', side: 'left', at: [235, 235] },
  { source: 'LeftStickTouch', side: 'left', at: [236, 150] },
  { source: 'RightTrigger', side: 'right', at: [580, 34] },
  { source: 'RightBumper', side: 'right', at: [580, 50] },
  { source: 'South', side: 'right', at: [580, 105] },
  { source: 'RightStick', side: 'right', at: [530, 195] },
  { source: 'Start', side: 'right', at: [470, 120] },
  { source: 'RightPaddle1', side: 'right', at: [645, 215] },
  { source: 'RightPaddle2', side: 'right', at: [645, 235] },
  { source: 'RightStickTouch', side: 'right', at: [644, 150] },
];
/** The name on the picture for a group of buttons that are drawn as one. */
export const GROUPED: Record<string, string> = { DPadUp: '십자키', South: 'A B X Y' };
export const GROUP_MEMBERS: Record<string, string[]> = {
  DPadUp: ['DPadUp', 'DPadDown', 'DPadLeft', 'DPadRight'],
  South: ['South', 'East', 'North', 'West'],
};
