// SPDX-License-Identifier: GPL-3.0-only
// What one input sends. Choosing an output saves it and closes; with "함께 누르기" the choices are added to what is there.
import { useEffect, useState } from 'react';
import type { Catalog, Output } from '@/api/types';
import { Icon } from '@/components/Icon';
import { Modal } from '@/components/Modal';
import { OutputChip } from '@/components/OutputChips';
import { mappingOf } from '@/lib/assign';
import { assign } from '@/lib/change';
import { INPUTS, ORIGINAL, OUTPUT_ICONS } from '@/lib/inputs';
import { keyFromCode } from '@/lib/keys';
import { outputLabel } from '@/lib/outputs';
import { t } from '@/locales';
import { currentProfile, useAppStore } from '@/stores/appStore';
import type { InputRef } from '@/stores/dialogStore';

type Kind = keyof Catalog;
const KINDS: Kind[] = ['gamepad', 'keyboard', 'mouse', 'system', 'app'];
const MAX = 8;
const ARROWS = { up: '↑', down: '↓', left: '←', right: '→', pull: '' };

export function inputName(ref: InputRef): { label: string; icon?: string } {
  if (ref.kind === 'button') return INPUTS[ref.source] ?? { label: ref.source };
  if (ref.kind === 'wheel') return { label: t.wheel[ref.input], icon: 'wheel' };
  if (ref.kind === 'direction') {
    const base = ref.direction === 'pull' ? INPUTS[ref.analog] : { label: t.analog[ref.analog], icon: ref.analog === 'LeftStick' ? 'l-stick' : 'r-stick' };
    return { icon: base.icon, label: `${base.label} ${ARROWS[ref.direction]}`.trim() };
  }
  return { label: t.touch.output, icon: 'touchpad' };
}

export function OutputDialog({ input, close }: { input: InputRef; close: () => void }) {
  const profile = useAppStore((s) => currentProfile(s)!);
  const layer = useAppStore((s) => s.layer);
  const catalog = useAppStore((s) => s.info!.outputs);
  const inLayer = input.kind !== 'region' && profile.layers.some((l) => l.id === layer) ? layer : null;
  const mapped = mappingOf(profile, inLayer, input);
  const [together, setTogether] = useState((mapped?.length ?? 0) > 1);
  const [kind, setKind] = useState<Kind>(mapped?.[0] && mapped[0].type !== 'none' ? mapped[0].type : 'gamepad');
  const [capturing, setCapturing] = useState(false);
  const [refused, setRefused] = useState(false);

  const real = (mapped ?? []).filter((o) => o.type !== 'none');
  const chosen = (type: string, key: string) => real.some((o) => o.type === type && o.key === key);
  /** what the input sends when nothing is chosen here */
  const original = input.kind === 'button' && ORIGINAL[input.source] ? [ORIGINAL[input.source]] : [];

  const pick = (output: Output) => {
    if (!together) {
      void assign(inLayer, input, [output]).then((done) => done && close());
      return;
    }
    const next = chosen(output.type, output.key!)
      ? real.filter((o) => o.type !== output.type || o.key !== output.key)
      : [...real, output].slice(0, MAX);
    void assign(inLayer, input, next.length ? next : undefined);
  };
  const clear = (outputs: Output[] | undefined) => void assign(inLayer, input, outputs).then((done) => done && close());

  useEffect(() => {
    if (!capturing) return;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      const key = keyFromCode(event.code);
      setCapturing(false);
      setRefused(!key);
      if (key) pick({ type: 'keyboard', key });
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  });

  const name = inputName(input);
  const region = input.kind === 'region';
  return (
    <Modal title={<>{name.icon && <Icon name={name.icon} />}<span>{name.label}</span></>} onClose={close}>
      <div className="picker__now">
        <span className="picker__heading">{t.outputs.current}</span>
        {!mapped && (
          <span className="picker__sent">
            {original.length ? <OutputChip output={original[0]} catalog={catalog} /> : null}
            <span className="note">{inLayer ? t.map.follows : t.outputs.ownAction}</span>
          </span>
        )}
        {mapped?.map((output) => (
          <span className="picker__sent" key={`${output.type}:${output.key}`}>
            <OutputChip output={output} catalog={catalog} />
            <span className="picker__sentname">{output.type === 'none' ? t.outputs.disabled : outputLabel(output, catalog)}</span>
            {mapped.length > 1 && (
              <button className="iconbutton" aria-label={t.outputs.remove} onClick={() => void assign(inLayer, input, mapped.filter((o) => o !== output))}>
                <Icon name="window-close" />
              </button>
            )}
          </span>
        ))}
      </div>
      {mapped?.map((output, index) => catalog.gamepad.find((e) => output.type === 'gamepad' && e.key === output.key)?.analog && (
        <label className="row" key={output.key}>
          <span className="row__label">{t.outputs.amount} · {outputLabel(output, catalog)}</span>
          <span className="row__control">
            <input
              type="range" min={5} max={100} step={5} defaultValue={Math.round((output.value ?? 1) * 100)}
              onPointerUp={(e) => amount(index, Number(e.currentTarget.value))} onKeyUp={(e) => amount(index, Number(e.currentTarget.value))}
              onInput={(e) => { e.currentTarget.nextElementSibling!.textContent = `${e.currentTarget.value}%`; }}
            />
            <span className="row__value">{Math.round((output.value ?? 1) * 100)}%</span>
          </span>
        </label>
      ))}

      <div className="picker__special">
        {!region && <button className={!mapped ? 'is-on' : undefined} onClick={() => clear(undefined)}>{inLayer ? t.map.follows : t.outputs.original}</button>}
        {!region && <button className={mapped?.[0]?.type === 'none' ? 'is-on' : undefined} onClick={() => clear([{ type: 'none', key: null }])}>{t.outputs.none}</button>}
        <label className="picker__together" title={t.outputs.togetherNote}>
          <span>{t.outputs.together}</span>
          <input type="checkbox" className="switch" checked={together} onChange={(e) => setTogether(e.target.checked)} />
        </label>
      </div>

      <div className="choice picker__kinds">
        {KINDS.map((item) => (
          <button key={item} className={kind === item ? 'is-on' : undefined} onClick={() => { setKind(item); setCapturing(false); setRefused(false); }}>{t.outputs[item]}</button>
        ))}
      </div>
      {kind === 'keyboard' && (
        <div className="picker__capture">
          <button className={capturing ? 'is-on' : undefined} onClick={() => { setCapturing(!capturing); setRefused(false); }}>
            {capturing ? t.outputs.capturing : t.outputs.capture}
          </button>
          {refused && <span className="note">{t.outputs.captureFail}</span>}
        </div>
      )}
      <div className={`picker__grid picker__grid--${kind}`}>
        {catalog[kind].map((entry) => {
          const icon = kind === 'gamepad' ? OUTPUT_ICONS[entry.key] : undefined;
          return (
            <button key={entry.key} className={chosen(kind, entry.key) ? 'is-on' : undefined} aria-pressed={chosen(kind, entry.key)} onClick={() => pick({ type: kind, key: entry.key })}>
              {icon && <Icon name={icon} />}<span>{outputLabel({ type: kind, key: entry.key }, catalog)}</span>
            </button>
          );
        })}
      </div>
      {together && <div className="dialog__buttons"><button className="is-primary" onClick={close}>{t.dialog.ok}</button></div>}
    </Modal>
  );

  function amount(index: number, percent: number) {
    const next = (mapped ?? []).map((o, i) => (i === index ? { ...o, value: percent === 100 ? null : percent / 100 } : o));
    void assign(inLayer, input, next);
  }
}
