// SPDX-License-Identifier: GPL-3.0-only
// Changing a mapping the way the screens do it: asking first when it would take the Steam button or the quick menu away.
import type { Output } from '@/api/types';
import { t, fill } from '@/locales';
import { currentProfile, useAppStore } from '@/stores/appStore';
import { confirm, openDialog, type InputRef } from '@/stores/dialogStore';
import { lost, setMapping } from './assign';
import { INPUTS } from './inputs';

/** Returns false when the user gave it up. */
export async function assign(layer: string | null, input: InputRef, outputs: Output[] | undefined): Promise<boolean> {
  const state = useAppStore.getState();
  const profile = currentProfile(state);
  if (!profile) return false;
  // a layer is only there while it is held, so the profile itself is what is guarded
  const taken = !layer && input.kind === 'button' ? lost(profile, input.source, outputs) : undefined;
  if (!taken || input.kind !== 'button') {
    state.edit((d) => setMapping(d, layer, input, outputs));
    return true;
  }
  const name = t.required[taken];
  if (!(await confirm(fill(t.required.last, { function: name }), t.required.move))) return false;
  const target = await new Promise<string | null>((done) => openDialog({ kind: 'move', output: taken, from: input.source, done }));
  if (!target) return false;
  if (profile.buttons[target] && !(await confirm(fill(t.required.taken, { button: INPUTS[target]?.label ?? target, function: name }), t.dialog.change))) return false;
  state.edit((d) => {
    setMapping(d, null, { kind: 'button', source: target }, [{ type: 'gamepad', key: taken }]);
    setMapping(d, null, input, outputs);
  });
  return true;
}
