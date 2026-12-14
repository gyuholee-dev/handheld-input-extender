// SPDX-License-Identifier: GPL-3.0-only
// Back to the defaults: the selected block, or all that the tab on screen shows. Saved like any other change.
import type { AnalogName, Profile } from '@/api/types';
import { emptyBody, scopeOf } from '@/lib/profiles';
import { currentProfile, useAppStore, type Tab } from '@/stores/appStore';
import { refOfButton } from './assign';
import { assign } from './change';

/** what each of the two tabs shows */
const ANALOGS: Record<'sticks' | 'triggers', AnalogName[]> = { sticks: ['LeftStick', 'RightStick'], triggers: ['LeftTrigger', 'RightTrigger'] };
const STICK_BLOCKS: Record<string, AnalogName> = { LStick: 'LeftStick', RStick: 'RightStick' };

const clearAnalogs = (draft: Profile, layer: string | null, names: AnalogName[]) => {
  for (const name of names) {
    delete scopeOf(draft, layer).analogs[name];
    delete scopeOf(draft, layer).analog_buttons[name];
  }
};

const layerOn = (profile: Profile, layer: string | null) => profile.layers.find((l) => l.id === layer)?.id ?? null;

/** The change that puts the whole tab back; null when there is nothing to put back. */
export function tabReset(profile: Profile, layer: string | null, tab: Tab): ((draft: Profile) => void) | null {
  const current = layerOn(profile, layer);
  const own = scopeOf(profile, current);
  if (tab === 'buttons') {
    const changed = Object.keys(own.buttons).length || Object.keys(own.wheel).length || own.analog_buttons.LeftTrigger || own.analog_buttons.RightTrigger
      || ANALOGS.sticks.some((name) => own.analogs[name]);
    return changed ? (d) => {
      const mine = scopeOf(d, current);
      mine.buttons = {};
      mine.wheel = {};
      delete mine.analog_buttons.LeftTrigger;
      delete mine.analog_buttons.RightTrigger;
      for (const name of ANALOGS.sticks) delete mine.analogs[name];
    } : null;
  }
  if (tab === 'sticks' || tab === 'triggers') {
    const names = ANALOGS[tab];
    return names.some((name) => own.analogs[name] || own.analog_buttons[name]) ? (d) => clearAnalogs(d, current, names) : null;
  }
  if (tab === 'overlay') {
    const look = emptyBody(profile.name).overlay;
    const changed = profile.overlay.color !== look.color || profile.overlay.opacity !== look.opacity || profile.overlay.labels !== look.labels;
    return changed ? (d) => { d.overlay = emptyBody(d.name).overlay; } : null;
  }
  return null;
}

export function resetTab(): void {
  const state = useAppStore.getState();
  const profile = currentProfile(state);
  const change = profile && tabReset(profile, state.layer, state.tab);
  if (change) state.edit(change);
}

/** Puts back the block that is selected: an input of the overview, or a card of the sticks or of the triggers. */
export function resetSelected(): void {
  const state = useAppStore.getState();
  const profile = currentProfile(state);
  const selected = [...document.querySelectorAll('[data-active]')].find((element) => !element.closest('dialog'));
  if (!profile || !selected) return;
  const current = layerOn(profile, state.layer);
  if (state.tab === 'sticks' || state.tab === 'triggers') {
    const name = selected.closest('[data-analog]')?.getAttribute('data-analog') as AnalogName | undefined;
    if (name) state.edit((d) => clearAnalogs(d, current, [name]));
    return;
  }
  const id = state.tab === 'buttons' ? selected.getAttribute('data-input') : null;
  if (!id || id === 'Pad') return;
  if (STICK_BLOCKS[id]) state.edit((d) => clearAnalogs(d, current, [STICK_BLOCKS[id]]));
  else if (id === 'Wheel') state.edit((d) => { scopeOf(d, current).wheel = {}; });
  else void assign(current, refOfButton(id), undefined); // asks first when the Steam button or quick menu would be gone
}
