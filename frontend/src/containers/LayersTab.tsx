// SPDX-License-Identifier: GPL-3.0-only
// Layers: while a body button is held, the mappings of the layer are used over the profile's. What a layer does not set follows the profile.
import { useState } from 'react';
import type { Layer } from '@/api/types';
import { Icon } from '@/components/common/Icon';
import { fill, t } from '@/locales';
import { useAppStore } from '@/stores/appStore';
import { confirm } from '@/stores/dialogStore';
import { AnalogTab } from './AnalogTab';
import { ButtonsTab } from './ButtonsTab';
import { WheelTab } from './WheelTab';

const TRIGGERS = ['LeftTrigger', 'RightTrigger'];

export function LayersTab() {
  const layers = useAppStore((s) => s.draft!.layers);
  const profile = useAppStore((s) => s.draft!);
  const buttons = useAppStore((s) => s.info!.device.buttons);
  const hasWheel = useAppStore((s) => s.info!.device.has_wheel);
  const edit = useAppStore((s) => s.edit);
  const [picked, setPicked] = useState<string | null>(null);
  const current = layers.find((layer) => layer.id === picked) ?? layers[0];

  // a button that holds a layer does nothing else, so one that is mapped (anywhere) or holds another layer is not offered
  const mappedAnywhere = (source: string) => source in profile.buttons || profile.layers.some((layer) => source in layer.buttons);
  // nor is one that the daemon reads itself (it has a `key`): holding it cannot be told from InputPlumber
  const free = (source: string, own?: string) =>
    !TRIGGERS.includes(source) && (source === own || (!buttons.find((b) => b.source === source)?.key && !mappedAnywhere(source) && !layers.some((layer) => layer.hold === source)));

  const add = () => {
    const hold = buttons.find((b) => free(b.source));
    if (!hold) return;
    let n = layers.length + 1;
    while (layers.some((layer) => layer.id === `l${n}`)) n++;
    const layer: Layer = { id: `l${n}`, name: fill(t.layers.newName, { n: String(n) }), hold: hold.source, buttons: {}, wheel: {}, analogs: {}, analog_buttons: {} };
    edit((d) => { d.layers.push(layer); });
    setPicked(layer.id);
  };
  const change = (update: (layer: Layer) => void) => edit((d) => { update(d.layers.find((layer) => layer.id === current.id)!); });

  return (
    <div className="layers">
      <div className="box card fgroup layers__list">
        <div className="fgroup__head"><span className="fgroup__title">{t.tabs.layers}</span></div>
        {layers.map((layer) => (
          <button key={layer.id} className={layer.id === current?.id ? 'layers__item on' : 'layers__item'} onClick={() => setPicked(layer.id)}>
            <span>{layer.name}</span>
            <span className="sub">{fill(t.layers.whileHeld, { button: buttons.find((b) => b.source === layer.hold)?.label ?? layer.hold })}</span>
          </button>
        ))}
        <div className="fld fld--btn"><button onClick={add} disabled={!buttons.some((b) => free(b.source))}><Icon name="add" /><span>{t.layers.add}</span></button></div>
      </div>
      {current ? (
        <div className="layers__detail">
          <div className="box card fgroup">
            <div className="fld">
              <span className="fld__label"><span className="ti">{t.layers.name}</span></span>
              <input value={current.name} maxLength={40} onChange={(e) => change((layer) => { layer.name = e.target.value; })} />
            </div>
            <div className="fld">
              <span className="fld__label"><span className="ti">{t.layers.hold}</span><span className="sub">{t.layers.holdNote}</span></span>
              <select value={current.hold} onChange={(e) => change((layer) => { layer.hold = e.target.value; })}>
                {buttons.filter((b) => free(b.source, current.hold)).map((b) => <option key={b.source} value={b.source}>{b.label}</option>)}
              </select>
            </div>
            <div className="fld fld--btn">
              <button onClick={async () => { if (await confirm(fill(t.layers.deleteConfirm, { name: current.name }))) { edit((d) => { d.layers = d.layers.filter((layer) => layer.id !== current.id); }); setPicked(null); } }}>
                <Icon name="delete" /><span>{t.layers.delete}</span>
              </button>
            </div>
          </div>
          <p className="sub">{t.layers.follow}</p>
          <ButtonsTab key={current.id} layerId={current.id} />
          <details className="layers__more" open={!!Object.keys(current.analogs).length || !!Object.keys(current.analog_buttons).length}>
            <summary>{t.layers.analog}</summary>
            <AnalogTab layerId={current.id} />
          </details>
          {hasWheel && (
            <details className="layers__more" open={!!Object.keys(current.wheel).length}>
              <summary>{t.tabs.wheel}</summary>
              <WheelTab layerId={current.id} />
            </details>
          )}
        </div>
      ) : (
        <p className="sub">{t.layers.none}</p>
      )}
    </div>
  );
}
