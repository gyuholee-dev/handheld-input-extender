// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { entriesOf, GROUPS, groupOf, SECTIONS } from './outputGroups';

describe('the groups of the mapping popup', () => {
  it('lists the named keys first, in their order', () => {
    const keyboard = ['KeyEsc', 'KeyRight', 'KeyUp', 'KeyQ', 'KeyDown', 'KeyA', 'KeyLeft', 'KeyOdd'].map((key) => ({ key, label: key }));
    const listed = (id: string) => entriesOf(SECTIONS.flatMap((s) => s.groups).find((g) => g.id === id)!, { gamepad: [], keyboard, mouse: [], system: [], app: [] }).map((e) => e.key);
    expect(listed('letters')).toEqual(['KeyA', 'KeyQ']);
    expect(listed('editing')).toEqual(['KeyUp', 'KeyDown', 'KeyLeft', 'KeyRight', 'KeyEsc', 'KeyOdd']);
  });

  it('leaves the keyboard and the mouse out of the popup for now', () => {
    expect(GROUPS.filter((group) => group.kind === 'keyboard' || group.kind === 'mouse')).toEqual([]);
  });

  it('puts each key in its group and the rest in the group for the rest', () => {
    expect(['A', 'GUIDE', 'L3', 'R3_TOUCH'].map((key) => groupOf('gamepad', key).id)).toEqual(['buttons', 'buttons', 'directions', 'directions']);
    expect(['LT', 'RB', 'DPAD_UP', 'RS_LEFT', 'L4', 'CLIP'].map((key) => groupOf('gamepad', key).id)).toEqual(['shoulders', 'shoulders', 'directions', 'directions', 'extra', 'steam']);
    expect(['KeyF', 'KeyF5', 'KeyLeftShift', 'KeyKp1', 'KeyNumlock', 'KeyLeft', 'KeySpace'].map((key) => groupOf('keyboard', key).id))
      .toEqual(['letters', 'functions', 'modifiers', 'numpad', 'numpad', 'editing', 'editing']);
    expect(['KeyA', 'Key1', 'KeyComma'].map((key) => groupOf('keyboard', key).id)).toEqual(['letters', 'symbols', 'symbols']);
  });
});
