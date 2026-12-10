// SPDX-License-Identifier: GPL-3.0-only
// Drawing the touch regions on a picture of the screen.
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { ButtonRegion, Region, SliderRegion, Stick, StickRegion, Trigger } from '@/api/types';
import { Slider } from '@/components/Slider';
import { Icon } from '@/components/common/Icon';
import { OutputButton } from '@/components/OutputButton';
import { circular, free, fromDrag, insideScreen, moved, resized, split, MIN_SIZE, type Rect } from '@/lib/regions';
import { regionLabel } from '@/lib/profiles';
import { fill, t } from '@/locales';
import { useAppStore } from '@/stores/appStore';
import { confirm } from '@/stores/dialogStore';

const GRIDS = [0, 8, 16, 32];
const NEW_OUTPUT = { type: 'gamepad', key: 'A' } as const;
type Kind = Region['type'];
const KINDS: Kind[] = ['button', 'stick', 'slider', 'page'];
const STICKS: Stick[] = ['LeftStick', 'RightStick'];
const TRIGGERS: Trigger[] = ['LeftTrigger', 'RightTrigger'];

/** A region of a kind in the place of another; what the kind needs is chosen from what the other regions do not use yet. */
function make(kind: Kind, from: Pick<Region, 'id' | 'x' | 'y' | 'w' | 'h' | 'label'>, others: Region[]): Region {
  const base: Pick<Region, 'id' | 'x' | 'y' | 'w' | 'h' | 'label'> = { id: from.id, x: from.x, y: from.y, w: from.w, h: from.h, label: from.label }; // nothing else of the other kind is taken along
  if (kind === 'stick') {
    Object.assign(base, circular(base));
    const used = others.flatMap((r) => (r.type === 'stick' ? [r.stick] : []));
    return { ...base, type: 'stick', stick: STICKS.find((s) => !used.includes(s)) ?? 'RightStick', sensitivity: 1 };
  }
  if (kind === 'slider') {
    const used = others.flatMap((r) => (r.type === 'slider' ? [r.trigger] : []));
    return { ...base, type: 'slider', trigger: TRIGGERS.find((s) => !used.includes(s)) ?? 'RightTrigger', orientation: base.w > base.h ? 'horizontal' : 'vertical', sensitivity: 1 };
  }
  if (kind === 'page') return { ...base, type: 'page' };
  return { ...base, type: 'button', outputs: [{ ...NEW_OUTPUT }] };
}

type Drag =
  | { mode: 'draw'; startX: number; startY: number }
  | { mode: 'move' | 'resize'; id: string; startX: number; startY: number; from: Rect };

const newId = (regions: Region[]) => {
  let n = regions.length + 1;
  while (regions.some((r) => r.id === `r${n}`)) n++;
  return `r${n}`;
};

export const percent = (r: Rect) => ({ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` });

export function TouchTab() {
  const regions = useAppStore((s) => s.draft!.regions);
  const catalog = useAppStore((s) => s.info!.outputs);
  const edit = useAppStore((s) => s.edit);
  const panelOn = useAppStore((s) => s.settings?.touch_panel.enabled ?? false);
  const [selected, setSelected] = useState<string | null>(null);
  const [grid, setGrid] = useState(16);
  const [parts, setParts] = useState({ columns: 2, rows: 1 });
  const [full, setFull] = useState(false);
  const [kind, setKind] = useState<Kind>('button');
  const [ghost, setGhost] = useState<Rect | null>(null);
  const drag = useRef<Drag | null>(null);
  const screen = useRef<HTMLDivElement>(null);
  const current = regions.find((r) => r.id === selected);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('dialog[open]') && setFull(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [full]);

  const point = (e: PointerEvent) => {
    const box = screen.current!.getBoundingClientRect();
    return { x: (e.clientX - box.left) / box.width, y: (e.clientY - box.top) / box.height };
  };

  const down = (e: PointerEvent, mode: Drag['mode'], region?: Region) => {
    e.stopPropagation();
    const { x, y } = point(e);
    screen.current!.setPointerCapture(e.pointerId);
    drag.current = mode === 'draw' ? { mode, startX: x, startY: y } : { mode, id: region!.id, startX: x, startY: y, from: region! };
    setSelected(region?.id ?? null);
  };

  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const { x, y } = point(e);
    if (d.mode === 'draw') {
      const dragged = fromDrag(d.startX, d.startY, x, y, grid);
      const rect = dragged && kind === 'stick' ? circular(dragged) : dragged;
      setGhost(rect && rect.w >= MIN_SIZE && free(rect, regions) ? rect : null);
      return;
    }
    const dx = x - d.startX, dy = y - d.startY;
    const resizedOrMoved = d.mode === 'move' ? moved(d.from, dx, dy, grid) : resized(d.from, dx, dy, grid);
    const next = regions.find((r) => r.id === d.id)?.type === 'stick' && d.mode === 'resize' ? circular(resizedOrMoved) : resizedOrMoved;
    // a position that would overlap another region (or leave the screen) is not taken: the region stays where it last fitted
    if (!free(next, regions.filter((r) => r.id !== d.id)) || !insideScreen(next)) return;
    const now = regions.find((r) => r.id === d.id)!;
    if (now.x === next.x && now.y === next.y && now.w === next.w && now.h === next.h) return; // the pointer moved within a grid step
    edit((p) => { const r = p.regions.find((item) => item.id === d.id)!; Object.assign(r, { x: next.x, y: next.y, w: next.w, h: next.h }); });
  };

  const up = () => {
    if (drag.current?.mode === 'draw' && ghost) {
      const id = newId(regions);
      edit((p) => { p.regions.push(make(kind, { id, ...ghost, label: null }, p.regions)); });
      setSelected(id);
    }
    drag.current = null;
    setGhost(null);
  };

  const doSplit = () => {
    const area = current ?? { x: 0, y: 0, w: 1, h: 1 };
    const others = regions.filter((r) => r.id !== current?.id);
    const rects = split(area, parts.columns, parts.rows);
    if (!rects || !rects.every((rect) => free(rect, others))) return;
    edit((p) => {
      p.regions = p.regions.filter((r) => r.id !== current?.id);
      for (const rect of rects) p.regions.push({ id: newId(p.regions), ...rect, type: 'button', outputs: (current?.type === 'button' ? current.outputs : [NEW_OUTPUT]).map((o) => ({ ...o })), label: null });
    });
    setSelected(null);
  };

  const remove = () => { edit((p) => { p.regions = p.regions.filter((r) => r.id !== selected); }); setSelected(null); };

  const number = (key: 'columns' | 'rows', label: string) => (
    <label className="touch__number">
      {label}
      <input type="number" min={1} max={10} value={parts[key]} onChange={(e) => setParts({ ...parts, [key]: Math.max(1, Number(e.target.value) || 1) })} />
    </label>
  );

  return (
    <div className={full ? 'touch touch--full' : 'touch'}>
      {!full && (
        <label className="touch__builtin" title={t.touch.panelNote}>
          <input type="checkbox" className="sw" checked={panelOn} onChange={(e) => useAppStore.getState().setTouchPanel(e.target.checked)} />
          <span>{t.touch.panel}</span>
          <span className="sub">{t.touch.panelNote}</span>
        </label>
      )}
      <div className="touch__tools">
        <label>
          {t.touch.grid}
          <select value={grid} onChange={(e) => setGrid(Number(e.target.value))}>
            {GRIDS.map((g) => <option key={g} value={g}>{g ? `${g} × ${g * 0.625}` : t.touch.gridOff}</option>)}
          </select>
        </label>
        {number('columns', t.touch.columns)}
        {number('rows', t.touch.rows)}
        <button onClick={doSplit} title={t.touch.splitHint}><Icon name="grid_view" /><span>{t.touch.split}</span></button>
        <button disabled={!regions.length} onClick={async () => { if (await confirm(t.dialog.clearRegions)) { edit((p) => { p.regions = []; }); setSelected(null); } }}>
          <Icon name="layers_clear" /><span>{t.touch.clear}</span>
        </button>
        <button className="touch__full" onClick={() => setFull(!full)}>
          <Icon name={full ? 'fullscreen_exit' : 'fullscreen'} /><span>{full ? t.touch.exitFull : t.touch.full}</span>
        </button>
      </div>
      <div className="touch__main">
      <div className="touch__left">
      <div className="touch__stage">
        <div
          ref={screen} className={grid ? 'touch__screen touch__screen--grid' : 'touch__screen'}
          style={grid ? { backgroundSize: `${100 / grid}% ${160 / grid}%` } : undefined}
          onPointerDown={(e) => down(e, 'draw')} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        >
          {regions.map((region) => (
            <div
              key={region.id} className={`${region.id === selected ? 'region region--on' : 'region'} region--${region.type}`} style={percent(region)}
              onPointerDown={(e) => down(e, 'move', region)}
            >
              <span className="region__label">{regionLabel(region, catalog)}</span>
              <span className="region__handle" onPointerDown={(e) => down(e, 'resize', region)} />
            </div>
          ))}
          {ghost && <div className="region region--ghost" style={percent(ghost)} />}
        </div>
      </div>
      <p className="sub touch__hint">{t.touch.hint}</p>
      </div>
      <div className="touch__side">
      <div className="box card fgroup">
        <div className="fgroup__head"><span className="fgroup__title">{t.touch.regions} ({regions.length})</span></div>
        {regions.map((region) => (
          <button key={region.id} className={region.id === selected ? 'touch__item on' : 'touch__item'} onClick={() => setSelected(region.id)}>
            <span>{regionLabel(region, catalog) || region.id}</span><span className="sub">{t.touch.kinds[region.type]}</span>
          </button>
        ))}
        <div className="touch__add">
          {KINDS.map((item) => (
            <button key={item} className={kind === item ? 'primary' : undefined} onClick={() => setKind(item)}>＋ {t.touch.kinds[item]}</button>
          ))}
        </div>
        <p className="sub">{fill(t.touch.drawHint, { kind: t.touch.kinds[kind] })}</p>
      </div>
      <div className="box card fgroup touch__panel">
        {current ? (
          <>
            <div className="fld">
              <span className="fld__label">{t.touch.kind}</span>
              <div className="tabs">
                {KINDS.map((item) => (
                  <button
                    key={item} className={current.type === item ? 'on' : undefined}
                    onClick={() => current.type !== item && edit((p) => {
                      const at = p.regions.findIndex((r) => r.id === current.id);
                      p.regions[at] = make(item, p.regions[at], p.regions.filter((r) => r.id !== current.id));
                    })}
                  >{t.touch.kinds[item]}</button>
                ))}
              </div>
            </div>
            {current.type === 'button' && (
              <div className="fld">
                <span className="fld__label">{t.touch.output}</span>
                <OutputButton
                  title={t.touch.output} value={current.outputs} allowOriginal={false}
                  onChange={(outputs) => outputs && edit((p) => { (p.regions.find((r) => r.id === current.id) as ButtonRegion).outputs = outputs; })}
                />
              </div>
            )}
            {current.type === 'stick' && (
              <div className="fld">
                <span className="fld__label"><span className="ti">{t.touch.stick}</span><span className="sub">{t.touch.stickNote}</span></span>
                <select value={current.stick} onChange={(e) => edit((p) => { (p.regions.find((r) => r.id === current.id) as StickRegion).stick = e.target.value as Stick; })}>
                  {STICKS.map((s) => <option key={s} value={s}>{t.analog[s]}</option>)}
                </select>
              </div>
            )}
            {current.type === 'stick' && (
              <div className="fld">
                <span className="fld__label">{t.touch.size}</span>
                <span className="val">{t.touch.circle}</span>
              </div>
            )}
            {current.type === 'slider' && (
              <>
                <div className="fld">
                  <span className="fld__label"><span className="ti">{t.touch.trigger}</span><span className="sub">{t.touch.sliderNote}</span></span>
                  <select value={current.trigger} onChange={(e) => edit((p) => { (p.regions.find((r) => r.id === current.id) as SliderRegion).trigger = e.target.value as Trigger; })}>
                    {TRIGGERS.map((s) => <option key={s} value={s}>{t.analog[s]}</option>)}
                  </select>
                </div>
                <div className="fld">
                  <span className="fld__label">{t.touch.orientation}</span>
                  <select value={current.orientation} onChange={(e) => edit((p) => { (p.regions.find((r) => r.id === current.id) as SliderRegion).orientation = e.target.value as 'horizontal' | 'vertical'; })}>
                    <option value="vertical">{t.touch.vertical}</option>
                    <option value="horizontal">{t.touch.horizontal}</option>
                  </select>
                </div>
              </>
            )}
            {current.type === 'page' && <p className="sub">{t.touch.pageNote}</p>}
            {(current.type === 'stick' || current.type === 'slider') && (
              <div className="fld">
                <span className="fld__label">{t.touch.sensitivity}</span>
                <Slider
                  label={t.touch.sensitivity} value={current.sensitivity} min={0.1} max={4} step={0.1} show={(v) => v.toFixed(1)}
                  onChange={(value) => edit((p) => { (p.regions.find((r) => r.id === current.id) as StickRegion | SliderRegion).sensitivity = Math.round(value * 10) / 10; })}
                />
              </div>
            )}
            <div className="fld">
              <span className="fld__label">{t.touch.label}</span>
              <input
                value={current.label ?? ''} placeholder={t.touch.labelAuto} maxLength={24}
                onChange={(e) => edit((p) => { p.regions.find((r) => r.id === current.id)!.label = e.target.value || null; })}
              />
            </div>
            <div className="fld fld--btn">
              <button onClick={remove}><Icon name="delete" /><span>{t.touch.remove}</span></button>
            </div>
          </>
        ) : (
          <p className="sub">{t.touch.none}</p>
        )}
      </div>
      </div>
      </div>
    </div>
  );
}
