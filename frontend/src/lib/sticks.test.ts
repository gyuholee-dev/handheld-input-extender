// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it } from 'vitest';
import { emptyBody } from './profiles';
import { setSensitivity, setTarget, targetOf } from './sticks';

const profile = () => ({ id: 'p-1', ...emptyBody('p') });

describe('the directions of a stick', () => {
  it('keeps only what differs from the stick as it is', () => {
    const p = profile();
    expect(targetOf(p, 'LeftStick', 'up')).toBe('LeftStick:up');
    setTarget(p, 'LeftStick', 'up', 'LeftTrigger');
    setTarget(p, 'LeftStick', 'down', 'none');
    expect(p.analogs.LeftStick).toEqual({ output: 'LeftStick', sensitivity: 1, directions: { up: 'LeftTrigger', down: 'none' } });
    setTarget(p, 'LeftStick', 'up');
    setTarget(p, 'LeftStick', 'down');
    expect(p.analogs.LeftStick).toBeUndefined();
    setSensitivity(p, 'LeftStick', 1.5);
    expect(p.analogs.LeftStick?.sensitivity).toBe(1.5);
  });

  it('follows a stick that was sent to the other one, and can bring a direction back', () => {
    const p = profile();
    p.analogs.LeftStick = { output: 'RightStick', sensitivity: 1 };
    expect(targetOf(p, 'LeftStick', 'left')).toBe('RightStick:left');
    setTarget(p, 'LeftStick', 'left');
    expect(targetOf(p, 'LeftStick', 'left')).toBe('LeftStick:left');
    expect(targetOf(p, 'LeftStick', 'right')).toBe('RightStick:right');
  });
});
