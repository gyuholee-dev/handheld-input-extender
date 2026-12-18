// SPDX-License-Identifier: GPL-3.0-only
// The inputs and outputs: what each is called and which icon it has.

export const INPUTS = {
  South: ['A', 'a'], East: ['B', 'b'], North: ['X', 'x'], West: ['Y', 'y'],
  LeftBumper: ['LB', 'lb'], RightBumper: ['RB', 'rb'], LeftTrigger: ['LT', 'lt'], RightTrigger: ['RT', 'rt'],
  DPadUp: ['D-pad ↑', 'dpad-up'], DPadDown: ['D-pad ↓', 'dpad-down'], DPadLeft: ['D-pad ←', 'dpad-left'], DPadRight: ['D-pad →', 'dpad-right'],
  LeftStick: ['LS', 'ls'], RightStick: ['RS', 'rs'], Select: ['View', 'view'], Start: ['Menu', 'menu'],
  Guide: ['Legion L', 'legion-l'], QuickAccess: ['Legion R', 'legion-r'], QuickAccess2: ['Page', 'page'], Keyboard: ['Desktop', 'desktop'],
  LeftPaddle1: ['Y1', 'y1'], LeftPaddle2: ['Y2', 'y2'], RightPaddle1: ['Y3', 'y3'], RightPaddle2: ['M3', 'm3'],
  LeftStickTouch: ['M1', 'm1'], RightStickTouch: ['M2', 'm2'],
  VolumeDown: ['Vol −', 'volume-down'], VolumeUp: ['Vol +', 'volume-up'],
};

export const OUTPUTS = {
  A: ['A', 'a'], B: ['B', 'b'], X: ['X', 'x'], Y: ['Y', 'y'], LB: ['LB', 'lb'], RB: ['RB', 'rb'], LT: ['LT', 'lt'], RT: ['RT', 'rt'],
  UP: ['방향키 ↑', 'dpad-up'], DOWN: ['방향키 ↓', 'dpad-down'], LEFT: ['방향키 ←', 'dpad-left'], RIGHT: ['방향키 →', 'dpad-right'],
  LS: ['LS', 'ls'], RS: ['RS', 'rs'], VIEW: ['View', 'view'], MENU: ['Menu', 'menu'], GUIDE: ['Steam', 'steam-button'],
  QUICK: ['퀵메뉴', 'quick-menu'], SHOT: ['스크린샷', 'screenshot'], KBD: ['화상 키보드', 'virtual-keyboard'],
  L4: ['L4', 'l4'], L5: ['L5', 'l5'], R4: ['R4', 'r4'], R5: ['R5', 'r5'], L3T: ['L 터치', 'ls-touch'], R3T: ['R 터치', 'rs-touch'],
  REC: ['녹화', 'record'], CLIP: ['클립', 'clip'], MAG: ['돋보기', 'magnifier'], READ: ['화면 읽기', 'screen-reader'],
  VOLDOWN: ['Vol −', 'volume-down'], VOLUP: ['Vol +', 'volume-up'],
  QUIT: ['강제 종료', 'force-quit'], MARK: ['타임라인 표시', 'timeline-marker'], NONE: ['없음', ''],
};

/** what an input sends when nothing is mapped to it */
export const ORIGINAL = {
  South: 'A', East: 'B', North: 'X', West: 'Y', LeftBumper: 'LB', RightBumper: 'RB', LeftTrigger: 'LT', RightTrigger: 'RT',
  DPadUp: 'UP', DPadDown: 'DOWN', DPadLeft: 'LEFT', DPadRight: 'RIGHT', LeftStick: 'LS', RightStick: 'RS', Select: 'VIEW', Start: 'MENU',
  Guide: 'GUIDE', QuickAccess: 'QUICK', QuickAccess2: 'SHOT', Keyboard: 'KBD', LeftPaddle1: 'L4', LeftPaddle2: 'L5',
  RightPaddle1: 'R4', RightPaddle2: 'R5', LeftStickTouch: 'L3T', RightStickTouch: 'R3T', VolumeDown: 'VOLDOWN', VolumeUp: 'VOLUP',
};

export const DIRECTIONS = { up: ['위', '↑'], down: ['아래', '↓'], left: ['왼쪽', '←'], right: ['오른쪽', '→'] };
