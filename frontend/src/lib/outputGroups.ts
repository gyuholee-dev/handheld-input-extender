// SPDX-License-Identifier: GPL-3.0-only
// The outputs of the mapping popup in two levels. The daemon's catalog says what there is; here only where it is listed.
import { FEATURES } from './features';
import type { Catalog, CatalogEntry } from '@/api/types';

type Kind = keyof Catalog;
export type GroupId = 'buttons' | 'shoulders' | 'directions' | 'extra' | 'steam' | 'letters' | 'symbols' | 'editing' | 'modifiers' | 'functions' | 'numpad' | 'mouse' | 'system' | 'app';
export interface Group {
  id: GroupId; kind: Kind;
  /** takes these; without it, what no other group of the kind takes */
  takes?: (key: string) => boolean;
  /** these are listed first, in this order, the rest as the catalog has them */
  order?: string[];
}
export interface Section { id: 'gamepad' | 'keyboard' | 'mouse' | 'other'; groups: Group[] }

const oneOf = (...keys: string[]) => (key: string) => keys.includes(key);
const keys = (names: string) => names.split(' ').map((name) => `Key${name}`);

export const SECTIONS: Section[] = [
  { id: 'gamepad', groups: [
    { id: 'shoulders', kind: 'gamepad', takes: oneOf('LT', 'RT', 'LB', 'RB'), order: ['LT', 'RT', 'LB', 'RB'] },
    { id: 'buttons', kind: 'gamepad' },
    { id: 'extra', kind: 'gamepad', takes: oneOf('L4', 'R4', 'L5', 'R5') },
    { id: 'directions', kind: 'gamepad', takes: (key) => /^(DPAD|LS|RS)_|^[LR]3(_TOUCH)?$/.test(key),
      order: ['DPAD', 'LS', 'RS'].flatMap((of) => ['UP', 'DOWN', 'LEFT', 'RIGHT'].map((way) => `${of}_${way}`)) }, // then the sticks' click and touch
    { id: 'steam', kind: 'gamepad', takes: oneOf('SCREENSHOT', 'KEYBOARD', 'SCREEN_READER', 'MAGNIFIER', 'TIMELINE_MARKER', 'RECORD', 'CLIP', 'FORCE_QUIT') },
  ] },
  { id: 'keyboard', groups: [
    { id: 'letters', kind: 'keyboard', takes: (key) => /^Key[A-Z]$/.test(key), order: keys('A B C D E F G H I J K L M N O P Q R S T U V W X Y Z') },
    { id: 'symbols', kind: 'keyboard', takes: (key) => /^Key([0-9]|Minus|Equal|LeftBrace|RightBrace|Semicolon|Apostrophe|Grave|Backslash|Comma|Dot|Slash)$/.test(key),
      order: keys('1 2 3 4 5 6 7 8 9 0 Minus Equal LeftBrace RightBrace Semicolon Apostrophe Comma Dot Slash Backslash Grave') },
    // the arrows first, then keys that belong together side by side
    { id: 'editing', kind: 'keyboard', order: keys('Up Down Left Right Home End PageUp PageDown Insert Delete Backspace Enter Esc Tab Space Compose Sysrq ScrollLock Pause') },
    { id: 'modifiers', kind: 'keyboard', takes: (key) => /^Key((Left|Right)(Ctrl|Shift|Alt|Meta)|Capslock)$/.test(key), order: keys('LeftCtrl RightCtrl LeftShift RightShift LeftAlt RightAlt LeftMeta RightMeta Capslock') },
    { id: 'functions', kind: 'keyboard', takes: (key) => /^KeyF[0-9]+$/.test(key) },
    { id: 'numpad', kind: 'keyboard', takes: (key) => /^Key(Kp|Numlock)/.test(key),
      order: keys('Kp1 Kp2 Kp3 Kp4 Kp5 Kp6 Kp7 Kp8 Kp9 Kp0 KpPlus KpMinus KpAsterisk KpSlash KpDot KpEnter Numlock') },
  ] },
  { id: 'mouse', groups: [{ id: 'mouse', kind: 'mouse' }] },
  { id: 'other', groups: [{ id: 'system', kind: 'system' }, { id: 'app', kind: 'app' }] },
];

/** what the popup lists */
export const SHOWN = SECTIONS.filter((section) => FEATURES.keyboardMouseOutputs || (section.id !== 'keyboard' && section.id !== 'mouse'));
export const GROUPS = SHOWN.flatMap((section) => section.groups);
const ALL = SECTIONS.flatMap((section) => section.groups);

export function groupOf(kind: Kind, key: string): Group {
  const same = ALL.filter((group) => group.kind === kind);
  return same.find((group) => group.takes?.(key)) ?? same.find((group) => !group.takes)!;
}

export function entriesOf(group: Group, catalog: Catalog): CatalogEntry[] {
  const place = (key: string) => (group.order?.indexOf(key) ?? -1) + 1 || Infinity;
  return catalog[group.kind].filter((entry) => groupOf(group.kind, entry.key) === group).sort((a, b) => place(a.key) - place(b.key) || 0);
}
