// SPDX-License-Identifier: GPL-3.0-only
// Layers: while a body button is held, the mappings of the layer are used over the profile's.
import type { DeviceButton, Layer, Profile } from '@/api/types';
import { holdersOf } from '@/lib/assign';
import { REQUIRED } from '@/lib/inputs';
import { fill, t } from '@/locales';
import { currentProfile, useAppStore } from '@/stores/appStore';

const TRIGGERS = ['LeftTrigger', 'RightTrigger'];

/** The buttons that may hold a layer (`own`: the one the layer has now). A button that holds a layer does nothing else, so
 *  one that is mapped anywhere or holds another layer is not offered; nor is one the daemon reads itself (it has a `key`):
 *  holding it cannot be told from InputPlumber. */
export function holders(profile: Profile, buttons: DeviceButton[], own?: string): DeviceButton[] {
  const needed = REQUIRED.map((name) => holdersOf(profile, name)).filter((list) => list.length === 1).map((list) => list[0]);
  return buttons.filter((b) => !TRIGGERS.includes(b.source) && (b.source === own || (
    !needed.includes(b.source) &&
    !b.key && !(b.source in profile.buttons) && !profile.layers.some((l) => b.source in l.buttons || l.hold === b.source))));
}

export function addLayer(): void {
  const state = useAppStore.getState();
  const profile = currentProfile(state);
  if (!profile || !state.info) return;
  // the buttons on the back are the ones a finger can keep held
  const free = holders(profile, state.info.device.buttons);
  const hold = free.find((b) => b.source.includes('Paddle')) ?? free[0];
  if (!hold || profile.layers.length >= 8) {
    state.notify(t.layers.noRoom, true);
    return;
  }
  let n = profile.layers.length + 1;
  while (profile.layers.some((layer) => layer.id === `l${n}`)) n++;
  const layer: Layer = { id: `l${n}`, name: fill(t.layers.newName, { n: String(n) }), hold: hold.source, buttons: {}, wheel: {}, analogs: {}, analog_buttons: {} };
  state.edit((d) => { d.layers.push(layer); });
  state.setLayer(layer.id);
}
