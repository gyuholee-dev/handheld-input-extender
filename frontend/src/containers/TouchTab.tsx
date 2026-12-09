// SPDX-License-Identifier: GPL-3.0-only
// Drawing the touch regions on a picture of the screen.
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { ButtonRegion, Region } from '@/api/types';
import { Icon } from '@/components/common/Icon';
import { OutputButton } from '@/components/OutputButton';
import { free, fromDrag, moved, resized, split, type Rect } from '@/lib/regions';
import { regionLabel } from '@/lib/profiles';
import { t } from '@/locales';
import { useAppStore } from '@/stores/appStore';
import { confirm } from '@/stores/dialogStore';

const GRIDS = [0, 8, 16, 32];
const NEW_OUTPUT = { type: 'gamepad', key: 'A' } as const;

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
  const [selected, setSelected] = useState<string | null>(null);
  const [grid, setGrid] = useState(16);
  const [parts, setParts] = useState({ columns: 2, rows: 1 });
  const [full, setFull] = useState(false);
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
      const rect = fromDrag(d.startX, d.startY, x, y, grid);
      setGhost(rect && free(rect, regions) ? rect : null);
      return;
    }
    const dx = x - d.startX, dy = y - d.startY;
    const next = d.mode === 'move' ? moved(d.from, dx, dy, grid) : resized(d.from, dx, dy, grid);
    // a position that would overlap another region (or leave the screen) is not taken: the region stays where it last fitted
    if (!free(next, regions.filter((r) => r.id !== d.id)) || next.x + next.w > 1.000001 || next.y + next.h > 1.000001) return;
    edit((p) => { const r = p.regions.find((item) => item.id === d.id)!; Object.assign(r, { x: next.x, y: next.y, w: next.w, h: next.h }); });
  };

  const up = () => {
    if (drag.current?.mode === 'draw' && ghost) {
      const id = newId(regions);
      edit((p) => { p.regions.push({ id, ...ghost, type: 'button', outputs: [{ ...NEW_OUTPUT }], label: null }); });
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
      <div className="touch__stage">
        <div
          ref={screen} className={grid ? 'touch__screen touch__screen--grid' : 'touch__screen'}
          style={grid ? { backgroundSize: `${100 / grid}% ${160 / grid}%` } : undefined}
          onPointerDown={(e) => down(e, 'draw')} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        >
          {regions.map((region) => (
            <div
              key={region.id} className={region.id === selected ? 'region region--on' : 'region'} style={percent(region)}
              onPointerDown={(e) => down(e, 'move', region)}
            >
              <span className="region__label">{regionLabel(region, catalog)}</span>
              <span className="region__handle" onPointerDown={(e) => down(e, 'resize', region)} />
            </div>
          ))}
          {ghost && <div className="region region--ghost" style={percent(ghost)} />}
        </div>
      </div>
      <p className="sub touch__hint">{t.touch.hint} ({t.touch.count} {regions.length})</p>
      <div className="box card fgroup touch__panel">
        {current ? (
          <>
            {current.type === 'button' && (
              <div className="fld">
                <span className="fld__label">{t.touch.output}</span>
                <OutputButton
                  title={t.touch.output} value={current.outputs[0]} allowOriginal={false}
                  onChange={(output) => output && edit((p) => { (p.regions.find((r) => r.id === current.id) as ButtonRegion).outputs = [output]; })}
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
  );
}
