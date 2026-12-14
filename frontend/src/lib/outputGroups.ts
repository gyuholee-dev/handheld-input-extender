// SPDX-License-Identifier: GPL-3.0-only
// The outputs of the mapping popup in two levels. The daemon's catalog says what there is; here only where it is listed.
import type { Catalog, CatalogEntry } from '@/api/types';

type Kind = keyof Catalog;
export type GroupId = 'buttons' | 'shoulders' | 'directions' | 'extra' | 'steam' | 'letters' | 'symbols' | 'editing' | 'modifiers' | 'functions' | 'numpad' | 'mouse' | 'system' | 'app';
export interface Group { id: GroupId; kind: Kind; /** takes these; without it, what no other group of the kind takes */ takes?: (key: string) => boolean }
export interface Section { id: 'gamepad' | 'keyboard' | 'mouse' | 'other'; groups: Group[] }

const oneOf = (...keys: string[]) => (key: string) => keys.includes(key);

export const SECTIONS: Section[] = [
  { id: 'gamepad', groups: [
    { id: 'buttons', kind: 'gamepad' },
    { id: 'shoulders', kind: 'gamepad', takes: oneOf('LT', 'RT', 'LB', 'RB') },
    { id: 'directions', kind: 'gamepad', takes: (key) => /^(DPAD|LS|RS)_/.test(key) },
    { id: 'extra', kind: 'gamepad', takes: oneOf('L4', 'R4', 'L5', 'R5') },
    { id: 'steam', kind: 'gamepad', takes: oneOf('SCREENSHOT', 'KEYBOARD', 'SCREEN_READER', 'MAGNIFIER', 'TIMELINE_MARKER', 'RECORD', 'CLIP', 'FORCE_QUIT') },
  ] },
  { id: 'keyboard', groups: [
    { id: 'letters', kind: 'keyboard', takes: (key) => /^Key[A-Z]$/.test(key) },
    { id: 'symbols', kind: 'keyboard', takes: (key) => /^Key([0-9]|Minus|Equal|LeftBrace|RightBrace|Semicolon|Apostrophe|Grave|Backslash|Comma|Dot|Slash)$/.test(key) },
    { id: 'editing', kind: 'keyboard' },
    { id: 'modifiers', kind: 'keyboard', takes: (key) => /^Key((Left|Right)(Ctrl|Shift|Alt|Meta)|Capslock)$/.test(key) },
    { id: 'functions', kind: 'keyboard', takes: (key) => /^KeyF[0-9]+$/.test(key) },
    { id: 'numpad', kind: 'keyboard', takes: (key) => /^Key(Kp|Numlock)/.test(key) },
  ] },
  { id: 'mouse', groups: [{ id: 'mouse', kind: 'mouse' }] },
  { id: 'other', groups: [{ id: 'system', kind: 'system' }, { id: 'app', kind: 'app' }] },
];

export const GROUPS = SECTIONS.flatMap((section) => section.groups);

export function groupOf(kind: Kind, key: string): Group {
  const same = GROUPS.filter((group) => group.kind === kind);
  return same.find((group) => group.takes?.(key)) ?? same.find((group) => !group.takes)!;
}

export const entriesOf = (group: Group, catalog: Catalog): CatalogEntry[] =>
  catalog[group.kind].filter((entry) => groupOf(group.kind, entry.key) === group);
