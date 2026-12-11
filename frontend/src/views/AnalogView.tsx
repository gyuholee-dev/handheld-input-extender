// SPDX-License-Identifier: GPL-3.0-only
// Sticks and triggers: where each is sent and how sensitive, and using one as buttons (held while pushed past a share of
// its range). In a layer what is not changed here follows the profile.
import type { Analog, AnalogName, Mappings } from '@/api/types';
import { Icon } from '@/components/Icon';
import { OutputChips } from '@/components/OutputChips';
import { Slider } from '@/components/Slider';
import { mappingOf } from '@/lib/assign';
import { scopeOf } from '@/lib/profiles';
import { t } from '@/locales';
import { currentProfile, useAppStore } from '@/stores/appStore';
import { confirm, openDialog } from '@/stores/dialogStore';

type Direction = 'up' | 'down' | 'left' | 'right' | 'pull';
const SHAPES: { name: AnalogName; icon: string; with: AnalogName[]; directions: Direction[] }[] = [
  { name: 'LeftStick', icon: 'l-stick', with: ['LeftStick', 'RightStick'], directions: ['up', 'down', 'left', 'right'] },
  { name: 'RightStick', icon: 'r-stick', with: ['LeftStick', 'RightStick'], directions: ['up', 'down', 'left', 'right'] },
  { name: 'LeftTrigger', icon: 'lt', with: ['LeftTrigger', 'RightTrigger'], directions: ['pull'] },
  { name: 'RightTrigger', icon: 'rt', with: ['LeftTrigger', 'RightTrigger'], directions: ['pull'] },
];

export function AnalogView() {
  const profile = useAppStore((s) => currentProfile(s)!);
  const layer = useAppStore((s) => s.layer);
  const catalog = useAppStore((s) => s.info!.outputs);
  const edit = useAppStore((s) => s.edit);
  const current = profile.layers.find((l) => l.id === layer)?.id ?? null;
  const own: Mappings = scopeOf(profile, current);
  const analogs = { ...(current ? profile.analogs : {}), ...own.analogs };
  const pushed = { ...(current ? profile.analog_buttons : {}), ...own.analog_buttons };

  const setAnalog = (name: AnalogName, next: Analog) => edit((d) => {
    const target = scopeOf(d, current).analogs;
    const inherited: Analog = (current ? d.analogs[name] : undefined) ?? { output: name, sensitivity: 1 };
    // what is the same as without it is no mapping
    if (next.output === inherited.output && next.sensitivity === inherited.sensitivity) delete target[name];
    else target[name] = next;
  });
  const setThreshold = (name: AnalogName, threshold: number) => edit((d) => {
    const target = scopeOf(d, current).analog_buttons;
    const value = target[name] ?? structuredClone(d.analog_buttons[name]);
    if (value) target[name] = { ...value, threshold };
  });
  const reset = async (names: AnalogName[], ask?: string) => {
    if (ask && !(await confirm(ask))) return;
    edit((d) => {
      for (const name of names) {
        delete scopeOf(d, current).analogs[name];
        delete scopeOf(d, current).analog_buttons[name];
      }
    });
  };
  const changed = (name: AnalogName) => !!(own.analogs[name] || own.analog_buttons[name]);

  return (
    <div className="page">
      <div className="analog">
        {SHAPES.map(({ name, icon, with: targets, directions }) => {
          const output = analogs[name]?.output ?? name;
          const sensitivity = analogs[name]?.sensitivity ?? 1;
          const taken = new Set(Object.entries(analogs).filter(([source]) => source !== name).map(([, other]) => other!.output));
          const buttons = pushed[name];
          return (
            <section className={changed(name) ? 'card analog__card is-changed' : 'card analog__card'} key={name}>
              <div className="analog__head">
                <h2 className="card__title"><Icon name={icon} /><span>{t.analog[name]}</span></h2>
                <button disabled={!changed(name)} onClick={() => void reset([name])}><Icon name="restore" /><span>{current ? t.map.follows : t.defaults.button}</span></button>
              </div>
              <div className="row">
                <span className="row__label">{t.analog.output}</span>
                <div className="choice">
                  {targets.map((target) => (
                    <button key={target} className={output === target ? 'is-on' : undefined} disabled={taken.has(target)} onClick={() => setAnalog(name, { output: target, sensitivity })}>
                      {target === name ? t.analog.asIs : t.analog[target]}
                    </button>
                  ))}
                </div>
              </div>
              <div className="row">
                <span className="row__label">{t.analog.sensitivity}<span className="note">{t.analog.sensitivityNote}</span></span>
                <span className="row__control">
                  <Slider label={t.analog.sensitivity} value={sensitivity} min={0.1} max={4} step={0.1} show={(v) => v.toFixed(1)}
                    commit={(v) => setAnalog(name, { output, sensitivity: Math.round(v * 10) / 10 })} />
                </span>
              </div>
              <h3 className="analog__sub">{t.analog.asButtons}</h3>
              <p className="note">{t.analog.thresholdNote}</p>
              {directions.map((direction) => {
                const ref = { kind: 'direction' as const, analog: name, direction };
                const outputs = current && !own.analog_buttons[name] ? profile.analog_buttons[name]?.outputs[direction] : mappingOf(profile, current, ref);
                return (
                  <div className="row" key={direction}>
                    <span className="row__label">{t.analog[direction]}</span>
                    <button className="analog__output" onClick={() => openDialog({ kind: 'output', input: ref })}>
                      {outputs ? <OutputChips outputs={outputs} catalog={catalog} /> : <span>{t.analog.unset}</span>}
                    </button>
                  </div>
                );
              })}
              {buttons && (
                <div className="row">
                  <span className="row__label">{t.analog.threshold}</span>
                  <span className="row__control">
                    <Slider label={t.analog.threshold} value={Math.round(buttons.threshold * 100)} min={5} max={95} step={5} show={(v) => `${v}%`}
                      commit={(v) => setThreshold(name, v / 100)} />
                  </span>
                </div>
              )}
            </section>
          );
        })}
      </div>
      <div className="page__reset">
        <button disabled={!SHAPES.some((s) => changed(s.name))} onClick={() => void reset(SHAPES.map((s) => s.name), current ? t.defaults.layerConfirm : t.defaults.confirm)}>
          <Icon name="restore" /><span>{t.defaults.button}</span>
        </button>
      </div>
    </div>
  );
}
