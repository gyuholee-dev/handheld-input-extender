// SPDX-License-Identifier: GPL-3.0-only
// The settings of the selected region.
import type { Region, SliderRegion, StickRegion } from '@/api/types';
import { Icon } from '@/components/Icon';
import { OutputChips } from '@/components/OutputChips';
import { Slider } from '@/components/Slider';
import { t } from '@/locales';
import { useAppStore } from '@/stores/appStore';
import { openDialog } from '@/stores/dialogStore';
import { makeRegion, STICKS, TRIGGERS, type Kind } from './regionMake';

const KINDS: Kind[] = ['button', 'stick', 'slider', 'page'];

interface Props { region: Region; nudge: (mode: 'move' | 'resize', dx: number, dy: number) => void; removed: () => void }

export function RegionPanel({ region, nudge, removed }: Props) {
  const catalog = useAppStore((s) => s.info!.outputs);
  const edit = useAppStore((s) => s.edit);
  const change = (patch: Partial<StickRegion> | Partial<SliderRegion> | { label: string | null }) =>
    edit((p) => { Object.assign(p.regions.find((r) => r.id === region.id)!, patch); });
  const choice = <T extends string>(values: T[], value: T, label: (v: T) => string, pick: (v: T) => void) => (
    <span className="choice">
      {values.map((v) => <button key={v} className={v === value ? 'is-on' : undefined} onClick={() => v !== value && pick(v)}>{label(v)}</button>)}
    </span>
  );
  const step = (label: string, text: string, mode: 'move' | 'resize', dx: number, dy: number) => (
    <button className="touch__step" aria-label={label} onClick={() => nudge(mode, dx, dy)}>{text}</button>
  );

  return (
    <section className="card">
      <div className="row">
        <span className="row__label">{t.touch.kind}</span>
        {choice(KINDS, region.type, (k) => t.touch.kinds[k], (kind) => edit((p) => {
          const at = p.regions.findIndex((r) => r.id === region.id);
          p.regions[at] = makeRegion(kind, p.regions[at], p.regions.filter((r) => r.id !== region.id));
        }))}
      </div>
      {region.type === 'button' && (
        <div className="row">
          <span className="row__label">{t.touch.output}</span>
          <button onClick={() => openDialog({ kind: 'output', input: { kind: 'region', id: region.id } })}><OutputChips outputs={region.outputs} catalog={catalog} /></button>
        </div>
      )}
      {region.type === 'stick' && (
        <div className="row">
          <span className="row__label">{t.touch.stick}<span className="note">{t.touch.stickNote}</span></span>
          {choice(STICKS, region.stick, (s) => t.analog[s], (stick) => change({ stick }))}
        </div>
      )}
      {region.type === 'slider' && (
        <>
          <div className="row">
            <span className="row__label">{t.touch.trigger}<span className="note">{t.touch.sliderNote}</span></span>
            {choice(TRIGGERS, region.trigger, (s) => t.analog[s], (trigger) => change({ trigger }))}
          </div>
          <div className="row">
            <span className="row__label">{t.touch.orientation}</span>
            {choice(['vertical', 'horizontal'], region.orientation, (o) => t.touch[o], (orientation) => change({ orientation }))}
          </div>
        </>
      )}
      {region.type === 'page' && <p className="note">{t.touch.pageNote}</p>}
      {(region.type === 'stick' || region.type === 'slider') && (
        <div className="row">
          <span className="row__label">{t.touch.sensitivity}</span>
          <span className="row__control">
            <Slider label={t.touch.sensitivity} value={region.sensitivity} min={0.1} max={4} step={0.1} show={(v) => v.toFixed(1)} commit={(v) => change({ sensitivity: Math.round(v * 10) / 10 })} />
          </span>
        </div>
      )}
      <div className="row">
        <span className="row__label">{t.touch.label}</span>
        <input
          aria-label={t.touch.label}
          defaultValue={region.label ?? ''} placeholder={t.touch.labelAuto} maxLength={24}
          onBlur={(e) => change({ label: e.target.value || null })} onKeyDown={(e) => { if (e.key === 'Enter') change({ label: e.currentTarget.value || null }); }}
        />
      </div>
      <div className="row">
        <span className="row__label">{t.touch.position}</span>
        <span className="row__control">
          {step(t.touch.moveLeft, '←', 'move', -1, 0)}{step(t.touch.moveUp, '↑', 'move', 0, -1)}
          {step(t.touch.moveDown, '↓', 'move', 0, 1)}{step(t.touch.moveRight, '→', 'move', 1, 0)}
        </span>
      </div>
      <div className="row">
        <span className="row__label">{t.touch.size}</span>
        <span className="row__control">
          <span className="note">{t.touch.width}</span>{step(t.touch.narrower, '−', 'resize', -1, 0)}{step(t.touch.wider, '+', 'resize', 1, 0)}
          <span className="note">{t.touch.height}</span>{step(t.touch.shorter, '−', 'resize', 0, -1)}{step(t.touch.taller, '+', 'resize', 0, 1)}
        </span>
      </div>
      <div className="dialog__buttons">
        <button onClick={() => { edit((p) => { p.regions = p.regions.filter((r) => r.id !== region.id); }); removed(); }}>
          <Icon name="trash" /><span>{t.touch.remove}</span>
        </button>
      </div>
    </section>
  );
}
