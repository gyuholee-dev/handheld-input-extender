// SPDX-License-Identifier: GPL-3.0-only
// Sticks and triggers: where each is sent and how sensitive, and using one as buttons (held while pushed past a share of its range).
import type { AnalogName, Analog, AnalogButtons, Output } from '@/api/types';
import { OutputButton } from '@/components/OutputButton';
import { Slider } from '@/components/Slider';
import { scopeOf } from '@/lib/profiles';
import { t } from '@/locales';
import { useAppStore } from '@/stores/appStore';

type Direction = 'up' | 'down' | 'left' | 'right' | 'pull';
const SHAPES: { name: AnalogName; kind: 'stick' | 'trigger'; with: AnalogName[]; directions: Direction[] }[] = [
  { name: 'LeftStick', kind: 'stick', with: ['LeftStick', 'RightStick'], directions: ['up', 'down', 'left', 'right'] },
  { name: 'RightStick', kind: 'stick', with: ['LeftStick', 'RightStick'], directions: ['up', 'down', 'left', 'right'] },
  { name: 'LeftTrigger', kind: 'trigger', with: ['LeftTrigger', 'RightTrigger'], directions: ['pull'] },
  { name: 'RightTrigger', kind: 'trigger', with: ['LeftTrigger', 'RightTrigger'], directions: ['pull'] },
];

export function AnalogTab({ layerId }: { layerId?: string }) {
  const analogs = useAppStore((s) => scopeOf(s.draft!, layerId).analogs);
  const pushed = useAppStore((s) => scopeOf(s.draft!, layerId).analog_buttons);
  const edit = useAppStore((s) => s.edit);

  const setAnalog = (name: AnalogName, next: Analog | null) => edit((d) => {
    const target = scopeOf(d, layerId).analogs;
    // sent to itself with the sensitivity 1 is no mapping
    if (next && (next.output !== name || next.sensitivity !== 1)) target[name] = next;
    else delete target[name];
  });
  const setButtons = (name: AnalogName, change: (value: AnalogButtons) => void) => edit((d) => {
    const target = scopeOf(d, layerId).analog_buttons;
    const value = structuredClone(target[name] ?? { threshold: 0.5, outputs: {} });
    change(value);
    for (const [key, list] of Object.entries(value.outputs)) if (!list?.length) delete value.outputs[key as Direction];
    if (Object.keys(value.outputs).length) target[name] = value;
    else delete target[name];
  });

  const section = ({ name, kind, with: targets, directions }: (typeof SHAPES)[number]) => {
        const analog = analogs[name];
        const output = analog?.output ?? name;
        const sensitivity = analog?.sensitivity ?? 1;
        const taken = new Set(Object.entries(analogs).filter(([source]) => source !== name).map(([, other]) => other!.output));
        const buttons = pushed[name];
        return (
          <div className="fsection" key={name}>
            <div className="fgroup__head"><span className="fgroup__title">{t.analog[name]}</span></div>
            <div className={analog ? 'fld fld--changed' : 'fld'}>
              <span className="fld__label"><span className="ti">{t.analog.output}</span><span className="sub">{t.analog[`${kind}Note`]}</span></span>
              <select value={output} onChange={(e) => setAnalog(name, { output: e.target.value as AnalogName, sensitivity })}>
                {targets.map((target) => (
                  <option key={target} value={target} disabled={taken.has(target)}>{target === name ? `${t.analog[target]} (${t.analog.asIs})` : t.analog[target]}</option>
                ))}
              </select>
            </div>
            <div className="fld">
              <span className="fld__label"><span className="ti">{t.analog.sensitivity}</span><span className="sub">{t.analog.sensitivityNote}</span></span>
              <Slider
                label={t.analog.sensitivity} value={sensitivity} min={0.1} max={4} step={0.1} show={(v) => v.toFixed(1)}
                onChange={(value) => setAnalog(name, { output, sensitivity: Math.round(value * 10) / 10 })}
              />
            </div>
            <div className="fgroup__head"><span className="fgroup__title">{t.analog.asButtons}</span></div>
            <div className="fld">
              <span className="fld__label"><span className="ti">{t.analog.threshold}</span><span className="sub">{t.analog.thresholdNote}</span></span>
              <Slider
                label={t.analog.threshold} value={Math.round((buttons?.threshold ?? 0.5) * 100)} min={5} max={95} step={5} show={(v) => `${v}%`}
                onChange={(value) => setButtons(name, (b) => { b.threshold = value / 100; })}
              />
            </div>
            {directions.map((direction) => (
              <div className={buttons?.outputs[direction]?.length ? 'fld fld--changed' : 'fld'} key={direction}>
                <span className="fld__label"><span className="ti">{t.analog[direction]}</span></span>
                <OutputButton
                  title={`${t.analog[name]} ${t.analog[direction]}`} value={buttons?.outputs[direction]} allowOriginal={false}
                  onChange={(outputs?: Output[]) => setButtons(name, (b) => { b.outputs[direction] = outputs; })}
                />
              </div>
            ))}
          </div>
        );
  };
  const [leftStick, rightStick, leftTrigger, rightTrigger] = SHAPES;

  return (
    <div className="groups">
      <div className="box card fgroup">{section(leftStick)}</div>
      <div className="box card fgroup">{section(rightStick)}</div>
      <div className="box card fgroup">{section(leftTrigger)}{section(rightTrigger)}</div>
    </div>
  );
}
