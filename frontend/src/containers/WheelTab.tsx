// SPDX-License-Identifier: GPL-3.0-only
import type { WheelInput } from '@/api/types';
import { OutputButton } from '@/components/OutputButton';
import { scopeOf } from '@/lib/profiles';
import { t } from '@/locales';
import { useAppStore } from '@/stores/appStore';

const INPUTS: WheelInput[] = ['up', 'down', 'click'];

export function WheelTab({ layerId }: { layerId?: string }) {
  const wheel = useAppStore((s) => scopeOf(s.draft!, layerId).wheel);
  const edit = useAppStore((s) => s.edit);
  return (
    <div className="box card fgroup">
      <div className="fgroup__head"><span className="fgroup__title">{t.wheel.title}</span></div>
      {INPUTS.map((input) => (
        <div className={wheel[input] ? 'fld fld--changed' : 'fld'} key={input}>
          <span className="fld__label"><span className="ti">{t.wheel[input]}</span></span>
          <div className="fld__group">
            {wheel[input] && <button className="reset" onClick={() => edit((d) => { delete scopeOf(d, layerId).wheel[input]; })}>{t.buttons.reset}</button>}
            <OutputButton
              title={t.wheel[input]}
              value={wheel[input]}
              onChange={(outputs) => edit((d) => {
                const target = scopeOf(d, layerId).wheel;
                if (outputs) target[input] = outputs;
                else delete target[input];
              })}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
