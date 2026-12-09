// SPDX-License-Identifier: GPL-3.0-only
// The buttons of the device and what each sends. In a layer only the buttons the layer changes are listed; the others follow the profile.
import { useState } from 'react';
import { OutputButton } from '@/components/OutputButton';
import type { DeviceButton } from '@/api/types';
import { scopeOf } from '@/lib/profiles';
import { t } from '@/locales';
import { useAppStore } from '@/stores/appStore';

const TRIGGERS = ['LeftTrigger', 'RightTrigger'];

export function ButtonsTab({ layerId }: { layerId?: string }) {
  const buttons = useAppStore((s) => s.info!.device.buttons);
  const mapped = useAppStore((s) => scopeOf(s.draft!, layerId).buttons);
  const layers = useAppStore((s) => s.draft!.layers);
  const edit = useAppStore((s) => s.edit);
  const [added, setAdded] = useState<string[]>([]); // buttons picked to be changed in the layer that have no output yet
  const own = layers.find((layer) => layer.id === layerId)?.hold;

  // a trigger is set in the sticks and triggers tab; a button that holds a layer does nothing else
  const usable = buttons.filter((b) => !TRIGGERS.includes(b.source) && !(layerId ? b.source === own : layers.some((layer) => layer.hold === b.source)));

  const row = (button: DeviceButton) => {
    const value = mapped[button.source];
    return (
      <div className={value?.length ? 'fld fld--changed' : 'fld'} key={button.source}>
        <span className="fld__label">
          <span className="ti">{button.label}</span>
          <span className="sub">{layerId && !value?.length ? t.layers.follows : `${t.buttons.original}: ${button.original}`}</span>
        </span>
        <div className="fld__group">
          {value?.length && <button className="reset" onClick={() => edit((d) => { delete scopeOf(d, layerId).buttons[button.source]; })}>{t.buttons.reset}</button>}
          <OutputButton
            title={button.label} value={value}
            onChange={(outputs) => edit((d) => {
              const target = scopeOf(d, layerId).buttons;
              if (outputs) target[button.source] = outputs;
              else delete target[button.source];
            })}
          />
        </div>
      </div>
    );
  };

  if (layerId) {
    const shown = usable.filter((b) => mapped[b.source]?.length || added.includes(b.source));
    const rest = usable.filter((b) => !shown.includes(b));
    return (
      <div className="box card fgroup">
        <div className="fgroup__head"><span className="fgroup__title">{t.layers.changed}</span></div>
        {shown.map(row)}
        {!shown.length && <p className="sub">{t.layers.noneChanged}</p>}
        <div className="fld fld--btn">
          <select value="" disabled={!rest.length} onChange={(e) => e.target.value && setAdded([...added, e.target.value])}>
            <option value="">{t.layers.pick}</option>
            {rest.map((b) => <option key={b.source} value={b.source}>{b.label}</option>)}
          </select>
        </div>
      </div>
    );
  }

  const groups = new Map<string, DeviceButton[]>();
  for (const button of usable) groups.set(button.group, [...(groups.get(button.group) ?? []), button]);
  return (
    <>
      <div className="groups">
        {[...groups].map(([group, items]) => (
          <div className="box card fgroup" key={group}>
            <div className="fgroup__head"><span className="fgroup__title">{group}</span></div>
            {items.map(row)}
          </div>
        ))}
      </div>
      <p className="sub">{t.buttons.note}</p>
    </>
  );
}
