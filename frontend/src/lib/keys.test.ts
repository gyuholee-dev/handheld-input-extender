// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import fixture from '../api/fixture.json';
import { keyFromCode } from './keys';

describe('keyFromCode', () => {
  const known = new Set(fixture.outputs.keyboard.map((entry) => entry.key));

  it('names only keys the daemon knows', () => {
    const codes = ['KeyA', 'Digit0', 'Numpad7', 'F12', 'Escape', 'ArrowUp', 'ShiftRight', 'NumpadEnter', 'ContextMenu', 'PrintScreen'];
    for (const code of codes) expect(known.has(keyFromCode(code)!), code).toBe(true);
  });

  it('refuses keys that cannot be assigned', () => {
    expect(keyFromCode('AudioVolumeUp')).toBeNull();
    expect(keyFromCode('F25')).toBeNull();
  });
});
