// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { groupOf } from './outputGroups';

describe('the groups of the mapping popup', () => {
  it('puts each key in its group and the rest in the group for the rest', () => {
    expect(['A', 'GUIDE', 'L3'].map((key) => groupOf('gamepad', key).id)).toEqual(['buttons', 'buttons', 'buttons']);
    expect(['DPAD_UP', 'RS_LEFT', 'L3_TOUCH', 'CLIP'].map((key) => groupOf('gamepad', key).id)).toEqual(['directions', 'directions', 'extra', 'steam']);
    expect(['KeyF', 'KeyF5', 'KeyLeftShift', 'KeyKp1', 'KeyNumlock', 'KeyLeft', 'KeySpace'].map((key) => groupOf('keyboard', key).id))
      .toEqual(['letters', 'functions', 'modifiers', 'numpad', 'numpad', 'editing', 'editing']);
    expect(['KeyA', 'Key1', 'KeyComma'].map((key) => groupOf('keyboard', key).id)).toEqual(['letters', 'symbols', 'symbols']);
  });
});
