// SPDX-License-Identifier: GPL-3.0-only
// What one input sends. Choosing an output saves it; with "다중 출력" the choices are added to what is there. The popup stays
// open whatever is chosen: the user closes it.
import { useEffect, useState, useRef, type FocusEvent, type KeyboardEvent } from 'react';
import type { Output } from '@/api/types';
import { BumperSign } from '@/components/BumperSign';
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
import { entriesOf, groupOf, GROUPS, SECTIONS, type Group } from '@/lib/outputGroups';
import { outputLabel } from '@/lib/outputs';
import { t } from '@/locales';
import { currentProfile, useAppStore } from '@/stores/appStore';
import type { InputRef } from '@/stores/dialogStore';
import { PressAssign } from './PressAssign';

// below this width the groups and the outputs of one take turns (styles/_picker.scss)
const phone = () => matchMedia('(max-width: 599px)').matches;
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
  const first = mapped?.find((o) => o.type !== 'none');
  const [group, setGroup] = useState<Group>(() => first && first.type !== 'none' ? groupOf(first.type, first.key!) : GROUPS[0]!);
  const [inside, setInside] = useState(!!first); // on a phone: the outputs of the group, not the groups
  const [pressing, setPressing] = useState(false);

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

  // LB and RB: the group before and after, around the ends. Not while a popup lies over this one.
  const picker = useRef<HTMLDivElement>(null);
  const step = (by: -1 | 1) => {
    setGroup(GROUPS[(GROUPS.indexOf(group) + by + GROUPS.length) % GROUPS.length]!);
  };
  useEffect(() => onBumper((by) => {
    if ([...document.querySelectorAll('dialog[open]')].at(-1) !== picker.current?.closest('dialog')) return false;
    releaseActive();
    step(by);
    return true;
  }));
  // what had the focus may be gone or hidden now: it goes to what is shown
  useEffect(() => {
    const active = document.activeElement;
    if (active !== document.body && active?.checkVisibility()) return;
    const shown = [...picker.current!.querySelectorAll<HTMLElement>('.picker__grid > .is-on, [aria-current], .picker__grid > button')]
      .filter((e) => e.checkVisibility());
    (shown.find((e) => e.matches('.picker__grid > .is-on')) ?? shown[0])?.focus();
  }, [group, inside]);
  const back = () => (phone() && inside ? setInside(false) : close());
  const groupButtons = () => [...picker.current!.querySelectorAll<HTMLElement>('.picker__group')];
  // the arrows on the groups: the outputs shown are those of the group they are on
  const arrived = (event: FocusEvent<HTMLElement>, item: Group) => {
    if (!event.target.matches(':focus-visible')) return; // a click says it itself
    // coming from the outputs, they go back to the group those are of, not to whichever is level with them
    if (event.relatedTarget?.closest('.picker__pane')) groupButtons()[GROUPS.indexOf(group)]!.focus();
    else setGroup(item);
  };
  const leave = (event: KeyboardEvent<HTMLElement>, item: Group) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (phone()) setInside(true);
      else {
        const grid = picker.current!.querySelector('.picker__grid')!;
        (grid.querySelector<HTMLElement>(':scope > .is-on') ?? grid.querySelector<HTMLElement>(':scope > button'))?.focus();
      }
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      // from one group to the next, never aside into the outputs; above the first is the popup's head
      const next = groupButtons()[GROUPS.indexOf(item) + (event.key === 'ArrowDown' ? 1 : -1)];
      if (!next && event.key === 'ArrowUp') return;
      event.preventDefault();
      next?.focus();
    }
  };
  const groupName = (of: Group) => t.outputs.groups[of.id];
  const section = SECTIONS.find((s) => s.groups.includes(group))!;

  const name = inputName(input);
  const region = input.kind === 'region';
  // the title says what the input sends now: what is set here, else what a layer takes over, else what the button is
  const sent = mapped ?? (inLayer ? mappingOf(profile, null, input) : undefined) ?? original;
  return (
    <Modal className="modal--picker" onClose={close} onBack={back} headEnd={<>
        <button onClick={() => setPressing(true)}>{t.outputs.press}</button>
        <div className="picker__together" title={t.outputs.togetherNote}>
          <span>{t.outputs.together}</span>
          <input type="checkbox" className="switch" aria-label={t.outputs.together} checked={together} onChange={(e) => setTogether(e.target.checked)} />
        </div>
    </>} over={pressing && (
      <PressAssign together={together} max={MAX} cancel={() => setPressing(false)} done={(outputs) => {
        setPressing(false);
        if (outputs.length) clear(outputs);
      }} />
    )} foot={!region && (
      // back to what it is without a setting, or (held) sending nothing
      <HoldHint label={t.outputs.footerY} tap={() => clear(undefined)} held={() => clear([{ type: 'none', key: null }])} />
    )} title={<>
      {name.icon && <Icon name={name.icon} />}<span>{name.label}</span>
      {sent.length > 0 && <><span className="modal__arrow">›</span><OutputChips outputs={sent} catalog={catalog} /></>}
    </>}>
      <div className={inside ? 'picker is-inside' : 'picker'} ref={picker}>
        <nav className="picker__nav" aria-label={t.outputs.categories}>
          {SECTIONS.map((part) => (
            <div className="picker__section" key={part.id}>
              <h3 className="picker__heading">{t.outputs[part.id]}</h3>
              {part.groups.map((item) => (
                <button key={item.id} className={item === group ? 'picker__group is-on' : 'picker__group'} aria-current={item === group || undefined} onClick={() => { setGroup(item); setInside(true); }} onFocus={(e) => arrived(e, item)} onKeyDown={(e) => leave(e, item)}>
                  {groupName(item)}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="picker__pane">
          <div className="picker__where">
            <BumperSign side="left" className="picker__bumper" press={() => step(-1)} />
            <button className="iconbutton picker__back" aria-label={t.footer.back} onClick={() => setInside(false)}><Icon name="chevronUp" /></button>
            <span>{t.outputs[section.id]} · {groupName(group)}</span>
            <BumperSign side="right" className="picker__bumper" press={() => step(1)} />
          </div>
          <div className="picker__outputs" key={group.id}>
            {mapped?.map((output, index) => catalog.gamepad.find((e) => output.type === 'gamepad' && e.key === output.key)?.analog && (
              <div className="row" key={output.key}>
                <span className="row__label">{t.outputs.amount} · {outputLabel(output, catalog)}</span>
                <span className="row__control">
                  <Slider label={t.outputs.amount} value={Math.round((output.value ?? 1) * 100)} min={5} max={100} step={5} show={(v) => `${v}%`} commit={(v) => amount(index, v)} />
                </span>
              </div>
            ))}

            <div className={`picker__grid picker__grid--${group.kind}`}>
              {entriesOf(group, catalog).map((entry) => {
                const kind = group.kind, icon = outputIcon(kind, entry.key);
                return (
                  <button key={entry.key} className={chosen(kind, entry.key) ? 'is-on' : undefined} aria-pressed={chosen(kind, entry.key)} onClick={() => pick({ type: kind, key: entry.key })}>
                    {icon && <Icon name={icon} />}<span>{outputLabel({ type: kind, key: entry.key }, catalog)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </Modal>
  );

  function amount(index: number, percent: number) {
    const next = (mapped ?? []).map((o, i) => (i === index ? { ...o, value: percent === 100 ? null : percent / 100 } : o));
    void assign(inLayer, input, next);
  }
}
