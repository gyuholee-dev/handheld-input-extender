// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import type { Profile } from '@/api/types';
import { holdersOf, lost, mappingOf, refOfButton, setMapping } from './assign';
import { emptyBody } from './profiles';

const profile = (): Profile => ({ id: 'p-1', ...emptyBody('a') });
const key = { type: 'keyboard' as const, key: 'KeyA' };

describe('assign', () => {
  it('keeps a trigger as a button in the analog mappings', () => {
    const draft = profile();
    setMapping(draft, null, refOfButton('LeftTrigger'), [key]);
    expect(draft.analog_buttons.LeftTrigger).toEqual({ threshold: 0.5, outputs: { pull: [key] } });
    expect(draft.buttons).toEqual({});
    setMapping(draft, null, refOfButton('LeftTrigger'), undefined);
    expect(draft.analog_buttons).toEqual({});
  });

  it('writes into the layer only', () => {
    const draft = profile();
    draft.layers.push({ id: 'l1', name: 'l', hold: 'LeftPaddle1', buttons: {}, wheel: {}, analogs: {}, analog_buttons: {} });
    setMapping(draft, 'l1', { kind: 'button', source: 'South' }, [key]);
    expect(mappingOf(draft, null, { kind: 'button', source: 'South' })).toBeUndefined();
    expect(mappingOf(draft, 'l1', { kind: 'button', source: 'South' })).toEqual([key]);
  });

  it('keeps the other directions of a stick when a layer changes one', () => {
    const draft = profile();
    setMapping(draft, null, { kind: 'direction', analog: 'LeftStick', direction: 'up' }, [key]);
    draft.layers.push({ id: 'l1', name: 'l', hold: 'LeftPaddle1', buttons: {}, wheel: {}, analogs: {}, analog_buttons: {} });
    setMapping(draft, 'l1', { kind: 'direction', analog: 'LeftStick', direction: 'down' }, [key]);
    expect(draft.layers[0].analog_buttons.LeftStick?.outputs).toEqual({ up: [key], down: [key] });
    expect(draft.analog_buttons.LeftStick?.outputs).toEqual({ up: [key] });
  });

  it('notices the last Steam button being taken away', () => {
    const draft = profile();
    expect(lost(draft, 'Guide', [key])).toBe('GUIDE');
    expect(lost(draft, 'QuickAccess', [{ type: 'none', key: null }])).toBe('QUICK');
    expect(lost(draft, 'South', [key])).toBeUndefined();
    draft.buttons.Select = [{ type: 'gamepad', key: 'GUIDE' }];
    expect(lost(draft, 'Guide', [key])).toBeUndefined();
    expect(holdersOf(draft, 'GUIDE')).toEqual(['Select', 'Guide']);
  });
});
