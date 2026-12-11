// SPDX-License-Identifier: GPL-3.0-only
// Back to the defaults what the tab on screen shows: asked first, then saved like any other change.
import type { AnalogName, Profile } from '@/api/types';
import { emptyBody, scopeOf } from '@/lib/profiles';
import { t } from '@/locales';
import { currentProfile, useAppStore, type Tab } from '@/stores/appStore';
import { confirm } from '@/stores/dialogStore';

const ANALOGS: AnalogName[] = ['LeftStick', 'RightStick', 'LeftTrigger', 'RightTrigger'];

interface Reset { ask: string; apply: (draft: Profile) => void }

/** What a reset would do now; null when there is nothing to put back. */
export function resetOf(profile: Profile, layer: string | null, tab: Tab): Reset | null {
  const current = profile.layers.find((l) => l.id === layer)?.id ?? null;
  const own = scopeOf(profile, current);
  const ask = current ? t.defaults.layerConfirm : t.defaults.confirm;
  if (tab === 'buttons') {
    const changed = Object.keys(own.buttons).length || Object.keys(own.wheel).length || own.analog_buttons.LeftTrigger || own.analog_buttons.RightTrigger;
    return changed ? {
      ask,
      apply: (d) => {
        const mine = scopeOf(d, current);
        mine.buttons = {};
        mine.wheel = {};
        delete mine.analog_buttons.LeftTrigger;
        delete mine.analog_buttons.RightTrigger;
      },
    } : null;
  }
  if (tab === 'analog') {
    return ANALOGS.some((name) => own.analogs[name] || own.analog_buttons[name]) ? {
      ask,
      apply: (d) => {
        for (const name of ANALOGS) {
          delete scopeOf(d, current).analogs[name];
          delete scopeOf(d, current).analog_buttons[name];
        }
      },
    } : null;
  }
  if (tab === 'overlay') {
    const look = emptyBody(profile.name).overlay;
    const changed = profile.overlay.color !== look.color || profile.overlay.opacity !== look.opacity || profile.overlay.labels !== look.labels;
    return changed ? { ask: t.defaults.overlayConfirm, apply: (d) => { d.overlay = emptyBody(d.name).overlay; } } : null;
  }
  return null;
}

export async function resetTab(): Promise<void> {
  const state = useAppStore.getState();
  const profile = currentProfile(state);
  const reset = profile && resetOf(profile, state.layer, state.tab);
  if (reset && (await confirm(reset.ask))) useAppStore.getState().edit(reset.apply);
}
