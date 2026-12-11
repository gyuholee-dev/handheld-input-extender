// SPDX-License-Identifier: GPL-3.0-only
import type { Output, Region, Stick, Trigger } from '@/api/types';
import { circular } from '@/lib/regions';

export type Kind = Region['type'];
type Base = Pick<Region, 'id' | 'x' | 'y' | 'w' | 'h' | 'label'>;

export const STICKS: Stick[] = ['LeftStick', 'RightStick'];
export const TRIGGERS: Trigger[] = ['LeftTrigger', 'RightTrigger'];
export const newOutput = (): Output => ({ type: 'gamepad', key: 'A' });

export const newId = (regions: Region[]) => {
  let n = regions.length + 1;
  while (regions.some((r) => r.id === `r${n}`)) n++;
  return `r${n}`;
};

/** A region of a kind in the place of another; what the kind needs is chosen from what the other regions do not use yet. */
export function makeRegion(kind: Kind, from: Base, others: Region[]): Region {
  const base: Base = { id: from.id, x: from.x, y: from.y, w: from.w, h: from.h, label: from.label }; // nothing else of the other kind is taken along
  if (kind === 'stick') {
    Object.assign(base, circular(base));
    const used = others.flatMap((r) => (r.type === 'stick' ? [r.stick] : []));
    return { ...base, type: 'stick', stick: STICKS.find((s) => !used.includes(s)) ?? 'RightStick', sensitivity: 1 };
  }
  if (kind === 'slider') {
    const used = others.flatMap((r) => (r.type === 'slider' ? [r.trigger] : []));
    const orientation = base.w * 1.6 > base.h ? 'horizontal' : 'vertical';
    return { ...base, type: 'slider', trigger: TRIGGERS.find((s) => !used.includes(s)) ?? 'RightTrigger', orientation, sensitivity: 1 };
  }
  if (kind === 'page') return { ...base, type: 'page' };
  return { ...base, type: 'button', outputs: [newOutput()] };
}
