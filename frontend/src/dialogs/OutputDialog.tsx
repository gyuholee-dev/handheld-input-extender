// SPDX-License-Identifier: GPL-3.0-only
// What one input sends. Choosing an output saves it; with "다중 출력" the choices are added to what is there. The popup stays
// open whatever is chosen: the user closes it.
import { useEffect, useLayoutEffect, useState, useRef, type FocusEvent, type KeyboardEvent } from 'react';
import type { Output } from '@/api/types';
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
import { entriesOf, groupOf, GROUPS, SHOWN, type Group } from '@/lib/outputGroups';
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
  // the group of what is set, when the popup lists it
  const own = first && first.type !== 'none' ? groupOf(first.type, first.key!) : undefined;
  const listed = own && GROUPS.includes(own) ? own : undefined;
  const [group, setGroup] = useState<Group>(listed ?? GROUPS[0]!);
  const [inside, setInside] = useState(!!listed); // on a phone: the outputs of the group, not the groups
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

  // All groups lie under one another in one list; the group list beside it leads to each, and says which one is at the top.
  const picker = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const going = useRef<Group | null>(null); // a smooth scroll on its way: what it passes is not the group shown
  const part = (of: Group) => list.current!.querySelector<HTMLElement>(`[data-group="${of.id}"]`)!;
  const jump = (of: Group) => { going.current = null; list.current!.scrollTop = part(of).offsetTop; };
  const show = (of: Group) => {
    setGroup(of);
    const top = part(of).offsetTop;
    going.current = Math.abs(list.current!.scrollTop - top) < 1 ? null : of;
    if (going.current) list.current!.scrollTo({ top, behavior: 'smooth' });
  };
  /** scrolled by hand (the wheel, the bar, a finger): whatever was on its way is off */
  const taken = () => { going.current = null; };
  const scrolled = () => {
    const area = list.current!;
    if (going.current) {
      if (Math.abs(area.scrollTop - part(going.current).offsetTop) < 2) going.current = null;
      return;
    }
    // where the controller or keyboard is, while that is in view; else the group at the top
    const box = area.getBoundingClientRect();
    const held = area.querySelector('[data-active]');
    const at = held && held.getBoundingClientRect().bottom > box.top && held.getBoundingClientRect().top < box.bottom
      ? held.closest<HTMLElement>('[data-group]')!
      : [...area.querySelectorAll<HTMLElement>('[data-group]')].filter((e) => e.offsetTop <= area.scrollTop + 42).at(-1);
    const found = GROUPS.find((g) => g.id === at?.dataset.group);
    if (found) setGroup(found);
  };
  // shown: at once at the group of what is set
  useLayoutEffect(() => jump(group), [inside]); // eslint-disable-line react-hooks/exhaustive-deps

  const groupButtons = () => [...picker.current!.querySelectorAll<HTMLElement>('.picker__group')];
  const firstOf = (of: Group) => part(of).querySelector<HTMLElement>('.picker__grid > .is-on') ?? part(of).querySelector<HTMLElement>('.picker__grid > button');
  // LB and RB: the group before and after, around the ends. Not while a popup lies over this one.
  useEffect(() => onBumper((by) => {
    if ([...document.querySelectorAll('dialog[open]')].at(-1) !== picker.current?.closest('dialog')) return false;
    releaseActive();
    const next = GROUPS[(GROUPS.indexOf(group) + by + GROUPS.length) % GROUPS.length]!;
    show(next);
    const button = groupButtons()[GROUPS.indexOf(next)]!;
    (button.checkVisibility() ? button : firstOf(next))?.focus({ preventScroll: true });
    return true;
  }));
  // what had the focus may be hidden now (the phone's two views): it goes to what is shown
  useEffect(() => {
    const active = document.activeElement;
    if (active !== document.body && active?.checkVisibility()) return;
    const current = picker.current!.querySelector<HTMLElement>('[aria-current]')!;
    const chosenOne = part(group).querySelector<HTMLElement>('.picker__grid > .is-on');
    [chosenOne, current, firstOf(group)].find((e) => e?.checkVisibility())?.focus({ preventScroll: true });
  }, [inside]); // eslint-disable-line react-hooks/exhaustive-deps
  const back = () => (phone() && inside ? setInside(false) : close());
  const pickGroup = (item: Group) => {
    if (!phone()) return show(item);
    setGroup(item);
    setInside(true);
  };
  const toOutputs = () => {
    if (phone()) return setInside(true);
    if (going.current) jump(going.current);
    firstOf(group)?.focus();
  };
  const returning = useRef(false);
  // the arrows on the groups: the list goes to the group they are on
  const arrived = (event: FocusEvent<HTMLElement>, item: Group) => {
    if (!event.target.matches(':focus-visible')) return; // a click says it itself
    if (returning.current) return;
    if (!event.relatedTarget?.closest('.picker__pane')) return show(item);
    // coming from the outputs, they go back to the group those are of, not to whichever is level with them
    const from = event.relatedTarget.closest<HTMLElement>('[data-group]')?.dataset.group;
    const source = GROUPS.find((g) => g.id === from) ?? group;
    setGroup(source);
    if (source === item) return;
    returning.current = true;
    groupButtons()[GROUPS.indexOf(source)]!.focus({ preventScroll: true });
    returning.current = false;
  };
  const leave = (event: KeyboardEvent<HTMLElement>, item: Group) => {
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      toOutputs();
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      // from one group to the next, never aside into the outputs; above the first is the popup's head
      const next = groupButtons()[GROUPS.indexOf(item) + (event.key === 'ArrowDown' ? 1 : -1)];
      // (the list is put at the first group at once: nothing of it then lies above this button, on the way to the head)
      if (!next && event.key === 'ArrowUp') return jump(item);
      event.preventDefault();
      next?.focus();
    }
  };
  const groupName = (of: Group) => t.outputs.groups[of.id];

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
          {SHOWN.map((part) => (
            <div className="picker__section" key={part.id}>
              <h3 className="picker__heading">{t.outputs[part.id]}</h3>
              {part.groups.map((item) => (
                <button key={item.id} className={item === group ? 'picker__group is-on' : 'picker__group'} aria-current={item === group || undefined} onClick={() => pickGroup(item)} onFocus={(e) => arrived(e, item)} onKeyDown={(e) => leave(e, item)}>
                  {groupName(item)}
                </button>
              ))}
            </div>
          ))}
        </nav>

        <div className="picker__pane">
          <div className="picker__bar">
            <button className="iconbutton picker__back" aria-label={t.footer.back} onClick={() => setInside(false)}><Icon name="chevronUp" /></button>
          </div>
          {mapped?.map((output, index) => catalog.gamepad.find((e) => output.type === 'gamepad' && e.key === output.key)?.analog && (
            <div className="row picker__amount" key={output.key}>
              <span className="row__label">{t.outputs.amount} · {outputLabel(output, catalog)}</span>
              <span className="row__control">
                <Slider label={t.outputs.amount} value={Math.round((output.value ?? 1) * 100)} min={5} max={100} step={5} show={(v) => `${v}%`} commit={(v) => amount(index, v)} />
              </span>
            </div>
          ))}
          <div className="picker__outputs" ref={list} onScroll={scrolled} onWheel={taken} onPointerDown={taken} onTouchStart={taken}>
            {GROUPS.map((item) => (
              <section className="picker__part" key={item.id} data-group={item.id} onFocus={(e) => { if (e.target.matches(':focus-visible')) { taken(); setGroup(item); } }}>
                <h4 className="picker__head">{groupName(item)}</h4>
                <div className={`picker__grid picker__grid--${item.kind}`}>
                  {entriesOf(item, catalog).map((entry) => {
                    const kind = item.kind, icon = outputIcon(kind, entry.key);
                    return (
                      <button key={entry.key} className={chosen(kind, entry.key) ? 'is-on' : undefined} aria-pressed={chosen(kind, entry.key)} onClick={() => pick({ type: kind, key: entry.key })}>
                        {icon && <Icon name={icon} />}<span>{outputLabel({ type: kind, key: entry.key }, catalog)}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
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
