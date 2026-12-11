// SPDX-License-Identifier: GPL-3.0-only
// One input on the overview: its icon and name, and what it sends. Selecting it opens where that is chosen.
import type { DeviceInfo, Output, Profile } from '@/api/types';
import { Icon } from '@/components/Icon';
import { OutputChips } from '@/components/OutputChips';
import { mappingOf, refOfButton } from '@/lib/assign';
import { INPUTS, ORIGINAL } from '@/lib/inputs';
import { fill, t } from '@/locales';
import { useAppStore } from '@/stores/appStore';
import { openDialog } from '@/stores/dialogStore';

export interface Entry {
  id: string;
  label: string;
  icon: string;
  /** what is shown on the right */
  outputs?: Output[];
  /** or an icon or text that is not an output */
  shown?: { icon?: string; text?: string };
  changed: boolean;
  open: () => void;
}

const STICKS = { LStick: { analog: 'LeftStick', icon: 'l-stick', label: 'L Stick' }, RStick: { analog: 'RightStick', icon: 'r-stick', label: 'R Stick' } } as const;

/** What the block `id` shows; null when the device has no such input. */
export function entryOf(id: string, profile: Profile, layer: string | null, device: DeviceInfo): Entry | null {
  const current = profile.layers.find((l) => l.id === layer);
  if (id === 'LStick' || id === 'RStick') {
    const { analog, icon, label } = STICKS[id];
    const own = current ?? profile;
    const buttons = own.analog_buttons[analog];
    const sent = own.analogs[analog];
    const effective = sent ?? profile.analogs[analog];
    const shown = buttons || (current && profile.analog_buttons[analog])
      ? { text: t.analog.asButtons }
      : { icon: (effective?.output ?? analog) === 'LeftStick' ? 'l-stick' : 'r-stick', text: effective && effective.sensitivity !== 1 ? `×${effective.sensitivity.toFixed(1)}` : undefined };
    return { id, label, icon, shown, changed: !!(buttons || sent), open: () => useAppStore.getState().setTab('analog') };
  }
  if (id === 'Pad') {
    return { id, label: 'Touchpad', icon: 'touchpad', shown: { icon: 'mouse' }, changed: false, open: () => useAppStore.getState().notify(t.map.padNote) };
  }
  if (id === 'Wheel') {
    if (!device.has_wheel) return null;
    const own = current ?? profile;
    const changed = Object.keys(own.wheel).length > 0;
    return { id, label: 'Wheel', icon: 'wheel', shown: changed ? { text: String(Object.keys(own.wheel).length) } : { icon: 'wheel' }, changed, open: () => openDialog({ kind: 'wheel' }) };
  }
  const button = device.buttons.find((b) => b.source === id);
  if (!button) return null;
  const look = INPUTS[id] ?? { label: button.label, icon: '' };
  if (current?.hold === id) {
    return { id, ...look, shown: { text: fill(t.map.holds, { name: current.name }) }, changed: true, open: () => openDialog({ kind: 'layer', id: current.id }) };
  }
  const ref = refOfButton(id);
  const mine = mappingOf(profile, layer, ref);
  const holding = profile.layers.find((l) => l.hold === id);
  let outputs = mine ?? (current ? mappingOf(profile, null, ref) : undefined);
  let shown: Entry['shown'];
  if (!outputs && holding) shown = { text: fill(t.map.holds, { name: holding.name }) };
  else if (!outputs) {
    const sent = id === 'LeftTrigger' || id === 'RightTrigger' ? current?.analogs[id] ?? profile.analogs[id] : undefined;
    if (sent && sent.output !== id) outputs = [{ type: 'gamepad', key: sent.output === 'LeftTrigger' ? 'LT' : 'RT' }];
    else if (ORIGINAL[id]) outputs = [ORIGINAL[id]];
    else if (button.key) shown = { icon: look.icon };
    else outputs = [];
  }
  const open = holding && !current ? () => openDialog({ kind: 'layer', id: holding.id }) : () => openDialog({ kind: 'output', input: ref });
  return { id, ...look, outputs, shown, changed: !!mine || (!current && !!holding), open };
}

interface Props { entry: Entry; cell?: boolean; select: (id: string | null) => void }

export function Block({ entry, cell, select }: Props) {
  const catalog = useAppStore((s) => s.info!.outputs);
  const { id, label, icon, outputs, shown, changed, open } = entry;
  return (
    <button
      className={`block${cell ? ' block--cell' : ''}${changed ? ' is-changed' : ''}`} onClick={open}
      data-input={id} onFocus={() => select(id)} onBlur={() => select(null)}
    >
      <span className="block__input">
        <Icon name={icon} label={cell ? label : undefined} />
        {!cell && <span className="block__label">{label}</span>}
      </span>
      {shown ? (
        <span className="chips"><span className="chip">{shown.icon && <Icon name={shown.icon} />}{shown.text && <span className="chip__text">{shown.text}</span>}</span></span>
      ) : <OutputChips outputs={outputs ?? []} catalog={catalog} />}
    </button>
  );
}
