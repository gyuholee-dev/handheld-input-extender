// SPDX-License-Identifier: GPL-3.0-only
// The touch regions, drawn on a picture of the screen. Dragging draws, moves and resizes; the same can be done with the
// buttons beside it. A drag is saved when the finger is lifted.
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import type { Region } from '@/api/types';
import { Icon } from '@/components/Icon';
import { regionLabel } from '@/lib/outputs';
import { circular, free, fromDrag, insideScreen, moved, place, resized, split, ASPECT, MIN_SIZE, type Rect } from '@/lib/regions';
import { t } from '@/locales';
import { currentProfile, useAppStore } from '@/stores/appStore';
import { confirm } from '@/stores/dialogStore';
import { makeRegion, newId, newOutput, type Kind } from './regionMake';
import { RegionPanel } from './RegionPanel';
import { regionBox } from './regionBox';

const GRIDS = [0, 8, 16, 32];
const KINDS: Kind[] = ['button', 'stick', 'slider', 'page'];
/** the size of a region that is added without drawing it */
const ADDED: Record<Kind, { w: number; h: number }> = {
  button: { w: 0.125, h: 0.2 }, stick: { w: 0.1875, h: 0.3 }, slider: { w: 0.0625, h: 0.4 }, page: { w: 0.5, h: 0.5 },
};

type Drag = { startX: number; startY: number } & ({ mode: 'draw' } | { mode: 'move' | 'resize'; id: string; from: Region });

export function TouchView() {
  const profile = useAppStore((s) => currentProfile(s)!);
  const catalog = useAppStore((s) => s.info!.outputs);
  const { edit, notify } = useAppStore.getState();
  const [selected, setSelected] = useState<string | null>(null);
  const [grid, setGrid] = useState(16);
  const [parts, setParts] = useState({ columns: 2, rows: 1 });
  const [full, setFull] = useState(false);
  const [kind, setKind] = useState<Kind>('button');
  const [drawn, setDrawn] = useState<Rect | null>(null);
  /** the region being dragged, where it is now: not saved until it is let go */
  const [dragged, setDragged] = useState<{ id: string; rect: Rect } | null>(null);
  const drag = useRef<Drag | null>(null);
  const screen = useRef<HTMLDivElement>(null);
  const regions = profile.regions;
  const current = regions.find((r) => r.id === selected);

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !document.querySelector('dialog[open]')) setFull(false); };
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
      const area = fromDrag(d.startX, d.startY, x, y, grid);
      const rect = area && kind === 'stick' ? circular(area) : area;
      setDrawn(rect && rect.w >= MIN_SIZE && free(rect, regions) ? rect : null);
      return;
    }
    const dx = x - d.startX, dy = y - d.startY;
    const shifted = d.mode === 'move' ? moved(d.from, dx, dy, grid) : resized(d.from, dx, dy, grid);
    const next = d.from.type === 'stick' && d.mode === 'resize' ? circular(shifted) : shifted;
    // a place that would overlap another region or leave the screen is not taken: the region stays where it last fitted
    if (free(next, regions.filter((r) => r.id !== d.id)) && insideScreen(next)) setDragged({ id: d.id, rect: next });
  };

  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.mode === 'draw' && drawn) {
      const id = newId(regions);
      edit((p) => { p.regions.push(makeRegion(kind, { id, ...drawn, label: null }, p.regions)); });
      setSelected(id);
    }
    if (dragged) {
      const { x, y, w, h } = dragged.rect;
      edit((p) => { Object.assign(p.regions.find((r) => r.id === dragged.id)!, { x, y, w, h }); });
    }
    setDrawn(null);
    setDragged(null);
  };

  const add = () => {
    const size = ADDED[kind];
    const spot = place(size.w, size.h, regions);
    if (!spot) { notify(t.touch.noRoom, true); return; }
    const id = newId(regions);
    edit((p) => { p.regions.push(makeRegion(kind, { id, ...spot, label: null }, p.regions)); });
    setSelected(id);
  };

  /** moves or resizes the selected region by one step of the grid */
  const nudge = (mode: 'move' | 'resize', dx: number, dy: number) => {
    if (!current) return;
    const across = grid ? 1 / grid : 0.01, along = grid ? ASPECT / grid : 0.016;
    const shifted = mode === 'move' ? moved(current, dx * across, dy * along, grid) : resized(current, dx * across, dy * along, grid);
    const next = current.type === 'stick' && mode === 'resize' ? circular({ ...shifted, w: dx ? shifted.w : shifted.h / ASPECT, h: dy ? shifted.h : shifted.w * ASPECT }) : shifted;
    if (!free(next, regions.filter((r) => r.id !== current.id)) || !insideScreen(next)) return;
    const { x, y, w, h } = next;
    edit((p) => { Object.assign(p.regions.find((r) => r.id === current.id)!, { x, y, w, h }); });
  };

  const divide = () => {
    const area = current ?? { x: 0, y: 0, w: 1, h: 1 };
    const others = regions.filter((r) => r.id !== current?.id);
    const rects = split(area, parts.columns, parts.rows);
    if (!rects || !rects.every((rect) => free(rect, others))) { notify(t.touch.noRoom, true); return; }
    edit((p) => {
      p.regions = p.regions.filter((r) => r.id !== current?.id);
      for (const rect of rects) {
        const outputs = (current?.type === 'button' ? current.outputs : [newOutput()]).map((o) => ({ ...o }));
        p.regions.push({ id: newId(p.regions), ...rect, type: 'button', outputs, label: null });
      }
    });
    setSelected(null);
  };

  const clear = async () => {
    if (!(await confirm(t.touch.clearConfirm, t.dialog.delete))) return;
    edit((p) => { p.regions = []; });
    setSelected(null);
  };

  const count = (key: 'columns' | 'rows') => (
    <span className="touch__count">
      <span>{t.touch[key]}</span>
      <input type="number" aria-label={t.touch[key]} min={1} max={10} value={parts[key]} onChange={(e) => setParts({ ...parts, [key]: Math.min(10, Math.max(1, Number(e.target.value) || 1)) })} />
    </span>
  );

  return (
    <div className={full ? 'touch touch--full' : 'touch'}>
      <div className="touch__work">
        <div className="touch__tools">
          <span className="touch__tool">
            <span>{t.touch.grid}</span>
            <span className="choice">
              {GRIDS.map((g) => <button key={g} className={grid === g ? 'is-on' : undefined} onClick={() => setGrid(g)}>{g || t.touch.gridOff}</button>)}
            </span>
          </span>
          <span className="touch__tool">
            {count('columns')}{count('rows')}
            <button onClick={divide}><Icon name="grid" /><span>{t.touch.split}</span></button>
          </span>
          <button className="touch__tool" disabled={!regions.length} onClick={clear}><Icon name="trash" /><span>{t.touch.clear}</span></button>
          <button className="touch__tool touch__expand" onClick={() => setFull(!full)}><Icon name="expand" /><span>{full ? t.touch.exitFull : t.touch.full}</span></button>
        </div>
        <div className="touch__stage">
          <div
            ref={screen} className={grid ? 'screen screen--edit screen--grid' : 'screen screen--edit'}
            style={grid ? { backgroundSize: `${100 / grid}% ${160 / grid}%` } : undefined}
            onPointerDown={(e) => down(e, 'draw')} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
          >
            {regions.map((region) => (
              <div
                key={region.id} className={`region region--${region.type}${region.id === selected ? ' is-on' : ''}`}
                style={regionBox(dragged?.id === region.id ? dragged.rect : region)} onPointerDown={(e) => down(e, 'move', region)}
              >
                <span className="region__label">{regionLabel(region, catalog)}</span>
                <span className="region__handle" onPointerDown={(e) => down(e, 'resize', region)} />
              </div>
            ))}
            {drawn && <div className="region region--drawn" style={regionBox(drawn)} />}
          </div>
        </div>
        <p className="note touch__hint">{t.touch.hint}</p>
      </div>
      <div className="touch__side">
        <section className="card">
          <h2 className="card__title">{t.touch.regions} ({regions.length})</h2>
          <div className="choice">
            {KINDS.map((item) => <button key={item} className={kind === item ? 'is-on' : undefined} onClick={() => setKind(item)}>{t.touch.kinds[item]}</button>)}
          </div>
          <button className="touch__add" onClick={add}><Icon name="plus" /><span>{t.touch.add}</span></button>
          <div className="menu">
            {regions.map((region) => (
              <button key={region.id} className={region.id === selected ? 'menu__item touch__item is-on' : 'menu__item touch__item'} onClick={() => setSelected(region.id)}>
                <span>{regionLabel(region, catalog)}</span><span className="note">{t.touch.kinds[region.type]}</span>
              </button>
            ))}
          </div>
        </section>
        {current
          ? <RegionPanel key={current.id} region={current} nudge={nudge} removed={() => setSelected(null)} />
          : <p className="note">{t.touch.none}</p>}
      </div>
    </div>
  );
}
