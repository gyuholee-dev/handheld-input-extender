// SPDX-License-Identifier: GPL-3.0-only
// What one input sends. Choosing an output saves it; with "다중 출력" the choices are added to what is there. The popup stays
// open whatever is chosen: the user closes it.
import { useEffect, useState, useRef } from 'react';
import type { Catalog, Output } from '@/api/types';
import { HoldHint } from '@/components/HoldHint';
import { Icon } from '@/components/Icon';
import { Modal } from '@/components/Modal';
import { OutputChips } from '@/components/OutputChips';
import { Slider } from '@/components/Slider';
import { mappingOf } from '@/lib/assign';
import { releaseActive } from '@/lib/active';
import { onBumper } from '@/lib/bumpers';
import { assign } from '@/lib/change';
import { INPUTS, ORIGINAL, outputIcon } from '@/lib/inputs';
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
      void assign(inLayer, input, [output]);
      return;
    }
    const next = chosen(output.type, output.key!)
      ? real.filter((o) => o.type !== output.type || o.key !== output.key)
      : [...real, output].slice(0, MAX);
    void assign(inLayer, input, next.length ? next : undefined);
  };
  const clear = (outputs: Output[] | undefined) => void assign(inLayer, input, outputs);
  const show = (next: Kind) => { setKind(next); setCapturing(false); setRefused(false); };

  // LB and RB: the kind before and after, around the ends. Not while a popup lies over this one.
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => onBumper((step) => {
    if ([...document.querySelectorAll('dialog[open]')].at(-1) !== bar.current?.closest('dialog')) return;
    releaseActive();
    show(KINDS[(KINDS.indexOf(kind) + step + KINDS.length) % KINDS.length]);
  }));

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
  // the title says what the input sends now: what is set here, else what a layer takes over, else what the button is
  const sent = mapped ?? (inLayer ? mappingOf(profile, null, input) : undefined) ?? original;
  return (
    <Modal onClose={close} footStart={
        <div className="picker__together" title={t.outputs.togetherNote}>
          <span>{t.outputs.together}</span>
          <input type="checkbox" className="switch" aria-label={t.outputs.together} checked={together} onChange={(e) => setTogether(e.target.checked)} />
        </div>
    } foot={!region && (
      // back to what it is without a setting, or (held) sending nothing
      <HoldHint label={t.outputs.footerY} tap={() => clear(undefined)} held={() => clear([{ type: 'none', key: null }])} />
    )} title={<>
      {name.icon && <Icon name={name.icon} />}<span>{name.label}</span>
      {sent.length > 0 && <><span className="modal__arrow">›</span><OutputChips outputs={sent} catalog={catalog} /></>}
    </>}>
      {mapped?.map((output, index) => catalog.gamepad.find((e) => output.type === 'gamepad' && e.key === output.key)?.analog && (
        <div className="row" key={output.key}>
          <span className="row__label">{t.outputs.amount} · {outputLabel(output, catalog)}</span>
          <span className="row__control">
            <Slider label={t.outputs.amount} value={Math.round((output.value ?? 1) * 100)} min={5} max={100} step={5} show={(v) => `${v}%`} commit={(v) => amount(index, v)} />
          </span>
        </div>
      ))}

      <div className="picker__kinds" ref={bar}>
        <Icon name="lb" className="picker__bumper picker__bumper--left" />
        <div className="choice picker__tabs">
          {KINDS.map((item) => (
            <button key={item} className={kind === item ? 'is-on' : undefined} onClick={() => show(item)}>{t.outputs[item]}</button>
          ))}
        </div>
        <Icon name="rb" className="picker__bumper picker__bumper--right" />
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
          const icon = outputIcon(kind, entry.key);
          return (
            <button key={entry.key} className={chosen(kind, entry.key) ? 'is-on' : undefined} aria-pressed={chosen(kind, entry.key)} onClick={() => pick({ type: kind, key: entry.key })}>
              {icon && <Icon name={icon} />}<span>{outputLabel({ type: kind, key: entry.key }, catalog)}</span>
            </button>
          );
        })}
      </div>
    </Modal>
  );

  function amount(index: number, percent: number) {
    const next = (mapped ?? []).map((o, i) => (i === index ? { ...o, value: percent === 100 ? null : percent / 100 } : o));
    void assign(inLayer, input, next);
  }
}
