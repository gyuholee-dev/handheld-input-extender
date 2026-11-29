// SPDX-License-Identifier: GPL-3.0-only
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { keyFromCode } from './keys';

describe('keyFromCode', () => {
  // the daemon's list of keys (the block between "KEYBOARD" and the next table)
  const source = readFileSync(fileURLToPath(new URL('../../../backend/app/outputs.py', import.meta.url)), 'utf8');
  const block = source.slice(source.indexOf('KEYBOARD: dict'), source.indexOf('MOUSE: dict'));
  const known = new Set([...block.matchAll(/"(Key\w+)":/g)].map((match) => match[1]));

  it('names only keys the daemon knows', () => {
    const codes = ['KeyA', 'Digit0', 'Numpad7', 'F12', 'Escape', 'ArrowUp', 'ShiftRight', 'NumpadEnter', 'ContextMenu', 'PrintScreen'];
    expect(known.size).toBeGreaterThan(90);
    for (const code of codes) expect(known.has(keyFromCode(code)!), code).toBe(true);
  });

  it('refuses keys that cannot be assigned', () => {
    expect(keyFromCode('AudioVolumeUp')).toBeNull();
    expect(keyFromCode('F25')).toBeNull();
  });
});
