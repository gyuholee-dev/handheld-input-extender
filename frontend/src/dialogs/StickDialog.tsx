// SPDX-License-Identifier: GPL-3.0-only
// A stick: where each of its directions goes, as far as it is pushed, and how sensitive it is. A direction is chosen at the
// top, then what it sends below. Y puts the chosen direction back, held it sends nothing.
import { useState } from 'react';
import type { DirectionTarget, StickDirection, StickName } from '@/api/types';
import { HoldHint } from '@/components/HoldHint';
import { Icon } from '@/components/Icon';
import { Modal } from '@/components/Modal';
import { Slider } from '@/components/Slider';
import { DIRECTIONS, setSensitivity, setTarget, targetOf } from '@/lib/sticks';
import { t } from '@/locales';
import { currentProfile, useAppStore } from '@/stores/appStore';

const STICKS = { LeftStick: { prefix: 'ls', side: 'L', icon: 'l-stick' }, RightStick: { prefix: 'rs', side: 'R', icon: 'r-stick' } } as const;
const ARROWS: Record<StickDirection, string> = { up: '↑', down: '↓', left: '←', right: '→' };

/** How a destination looks: its icon and a short name. */
function look(target: DirectionTarget): { icon?: string; label: string } {
  if (target === 'none') return { label: t.analog.nothing };
  if (target === 'LeftTrigger') return { icon: 'lt', label: 'LT' };
  if (target === 'RightTrigger') return { icon: 'rt', label: 'RT' };
  const [name, direction] = target.split(':') as [StickName, StickDirection];
  return { icon: `${STICKS[name].prefix}-${direction}`, label: `${STICKS[name].side} ${ARROWS[direction]}` };
}

export function StickDialog({ stick, close }: { stick: StickName; close: () => void }) {
  const profile = useAppStore((s) => currentProfile(s)!);
  const edit = useAppStore((s) => s.edit);
  const [at, setAt] = useState<StickDirection>('up');
  const sent = targetOf(profile, stick, at);
  const sensitivity = profile.analogs[stick]?.sensitivity ?? 1;

  const slot = (direction: StickDirection) => {
    const target = targetOf(profile, stick, direction);
    const { icon, label } = look(target);
    const changed = target !== `${stick}:${direction}`;
    return (
      <button className={`stick__slot${direction === at ? ' is-on' : ''}${changed ? ' is-changed' : ''}`} aria-current={direction === at || undefined} onClick={() => setAt(direction)}>
        <span>{t.analog[direction]}</span>
        <span className="stick__sent">{icon ? <Icon name={icon} /> : <span>–</span>}<span className="stick__name">{label}</span></span>
      </button>
    );
  };
  const choice = (target: DirectionTarget, className: string) => {
    const { icon, label } = look(target);
    return (
      <button className={`${className}${target === sent ? ' is-on' : ''}`} aria-label={label} aria-pressed={target === sent} onClick={() => edit((d) => setTarget(d, stick, at, target))}>
        <Icon name={icon!} />
      </button>
    );
  };
  const column = (name: StickName, trigger: DirectionTarget) => (
    <div className="stick__group">
      <h4>{t.analog[name]}</h4>
      <div className="stick__row">{choice(`${name}:up`, 'stick__way')}</div>
      <div className="stick__row">{choice(`${name}:left`, 'stick__way')}<span className="stick__way" />{choice(`${name}:right`, 'stick__way')}</div>
      <div className="stick__row">{choice(`${name}:down`, 'stick__way')}</div>
      {choice(trigger, 'stick__trigger')}
    </div>
  );

  return (
    <Modal className="modal--stick" onClose={close} title={<><Icon name={STICKS[stick].icon} /><span>{t.analog[stick]}</span></>}
      foot={<HoldHint label={t.outputs.footerY} tap={() => edit((d) => setTarget(d, stick, at))} held={() => edit((d) => setTarget(d, stick, at, 'none'))} />}>
      <div className="stick">
        <div className="stick__from">
          {slot(DIRECTIONS[0]!)}
          <div className="stick__middle">
            {slot('left')}
            <span className="stick__picture"><Icon name={STICKS[stick].icon} /></span>
            {slot('right')}
          </div>
          {slot('down')}
        </div>
        <div className="stick__line" />
        <div className="stick__to">
          {column('LeftStick', 'LeftTrigger')}
          {column('RightStick', 'RightTrigger')}
        </div>
        <div className="stick__sensitivity">
          <span>{t.analog.sensitivity}</span>
          <Slider label={t.analog.sensitivity} value={sensitivity} min={0.1} max={4} step={0.1} show={(v) => v.toFixed(1)}
            commit={(v) => edit((d) => setSensitivity(d, stick, Math.round(v * 10) / 10))} />
        </div>
      </div>
    </Modal>
  );
}
