// SPDX-License-Identifier: GPL-3.0-only
// The handheld seen from the front, in the coordinates of the wide layout (1280 x 648), with the lines from the blocks to
// its parts. The narrow window shows the part of it around the device; the blocks are laid over it in the same coordinates.
import type { MouseEvent } from 'react';
import type { Catalog, Region } from '@/api/types';
import type { LineStarts } from '@/lib/boardLayout';
import { regionLabel } from '@/lib/outputs';
import { t } from '@/locales';

/**
 * The line from blocks to their part of the device: the ids of the blocks, where on the wide surface it begins (a row of a side
 * column, or one of the two places in the middle) and its points in the narrow layout (the last one is on the device).
 */
type At = { side: 'left' | 'right'; row: number } | 'under' | 'volume';
type Guide = [string[], At, string];
const left = (row: number): At => ({ side: 'left', row });
const right = (row: number): At => ({ side: 'right', row });

const LINES: Guide[] = [
  [['LeftTrigger', 'LeftBumper'], left(0), '231.5,84 268,84 331,84'],
  [['Guide', 'Select'], left(1), '231.5,204 268,204 318,150 396,150'],
  [['LStick', 'LeftStick'], left(2), '231.5,324 268,324 341,212'],
  [['DPadLeft', 'DPadUp', 'DPadDown', 'DPadRight'], left(3), '231.5,444 268,444 342,292'],
  [['Keyboard', 'QuickAccess2'], left(4), '231.5,564 268,564 360,361.5'],
  [['RightTrigger', 'RightBumper'], right(0), '1048.5,84 1012,84 949,84'],
  [['QuickAccess', 'Start'], right(1), '1048.5,204 1012,204 962,150 884,150'],
  [['North', 'West', 'South', 'East'], right(2), '1048.5,324 1012,324 946,208'],
  [['RStick', 'RightStick'], right(3), '1048.5,444 1012,444 939,292'],
  [['Pad', 'Wheel'], right(4), '1048.5,564 1012,564 968,364 931,364'],
  [['LeftPaddle1', 'LeftPaddle2', 'RightPaddle1', 'RightPaddle2', 'LeftStickTouch', 'RightStickTouch'], 'under', '640,490.5 640,414'],
];
const VOLUME: Guide = [['VolumeDown', 'VolumeUp'], 'volume', '640,77.5 640,103.5'];

/** the device lies this far lower than the blocks around it: the extension buttons' lower edge is the side blocks' */
const DROP = 14;

/** `starts`: where the blocks are on the wide surface; without it (narrow) the lines are as written above. */
function Line({ line: [ids, at, points], selected, starts }: { line: Guide; selected: string | null; starts: LineStarts | null }) {
  const ends = points.split(' ').map((end) => end.split(',').map(Number) as [number, number]);
  // what lies on the device went down with it; the first points, at the blocks, stay (a line of two points: its first only)
  for (let i = Math.min(2, ends.length - 1); i < ends.length; i++) ends[i] = [ends[i]![0], ends[i]![1] + DROP];
  if (starts) {
    if (typeof at === 'string') ends[0] = [ends[0]![0], starts[at]];
    else {
      const row = starts.rows[at.row]!;
      const elbow = ends[1]![0];
      ends[0] = [starts[at.side], row];
      ends[1] = [at.side === 'left' ? Math.max(elbow, starts.left + starts.stub) : Math.min(elbow, starts.right - starts.stub), row];
    }
  }
  const [x1, y1] = ends[0]!;
  const [x2, y2] = ends[ends.length - 1]!;
  return (
    <g className={selected && ids.includes(selected) ? 'drawing__line is-on' : 'drawing__line'}>
      <polyline points={ends.map((end) => end.join(',')).join(' ')} />
      <circle cx={x1} cy={y1} r="2.5" />
      <circle cx={x2} cy={y2} r="2.5" />
    </g>
  );
}

const SCREEN = { x: 432, y: 136, w: 416, h: 260 };
const TRIGGER = 'M345,72 L345,52 Q345,34 369,34 L401,34 Q425,34 425,52 L425,72 Q425,76 421,76 L349,76 Q345,76 345,72 Z';

interface Props {
  selected: string | null;
  regions: Region[] | null;
  catalog: Catalog;
  /** a part of the device was clicked: the id of its block */
  pick: (id: string) => void;
  editTouch: () => void;
  /** where the lines begin on the wide surface (lib/boardLayout); null in the narrow layout */
  starts: LineStarts | null;
}

export function Drawing({ selected, regions, catalog, pick, editTouch, starts }: Props) {
  const part = (id: string, base = '') => ({ className: `drawing__part ${base}${selected === id ? ' is-on' : ''}`, 'data-part': id });
  const click = (event: MouseEvent) => {
    const id = (event.target as Element).closest('[data-part]')?.getAttribute('data-part');
    if (id) pick(id);
  };
  return (
    <svg className="drawing" viewBox="0 0 1280 648" role="img" aria-label="Lenovo Legion Go 2" onClick={click}>
      <g transform={`translate(0 ${DROP})`}>
      <rect className="drawing__body" x="310" y="118" width="660" height="296" rx="56" />
      <rect {...part('VolumeDown')} x="594" y="99" width="38" height="9" rx="4" />
      <rect {...part('VolumeUp')} x="648" y="99" width="38" height="9" rx="4" />

      <g className={regions ? 'drawing__touch' : undefined} onClick={regions ? editTouch : undefined}>
        <rect className="drawing__screen" x={SCREEN.x} y={SCREEN.y} width={SCREEN.w} height={SCREEN.h} rx="8" />
        {regions?.map((region) => {
          const x = SCREEN.x + region.x * SCREEN.w, y = SCREEN.y + region.y * SCREEN.h, w = region.w * SCREEN.w, h = region.h * SCREEN.h;
          return (
            <g key={region.id}>
              {region.type === 'stick'
                ? <ellipse className="drawing__region" cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} />
                : <rect className="drawing__region" x={x} y={y} width={w} height={h} rx="6" />}
              {region.type !== 'page' && <text className="drawing__name drawing__label" x={x + w / 2} y={y + h / 2}>{regionLabel(region, catalog).slice(0, 8)}</text>}
            </g>
          );
        })}
        {regions && <text className="drawing__hint" x="640" y="256">{t.map.editTouch}</text>}
        {regions && <text className="drawing__subhint" x="640" y="278">{t.map.editTouchHint}</text>}
      </g>

      <circle {...part('LStick')} cx="371" cy="212" r="30" />
      <circle {...part('LeftStick', 'drawing__cap')} cx="371" cy="212" r="18" />
      <rect className="drawing__part" x="361" y="263" width="20" height="58" rx="4" />
      <rect className="drawing__part" x="342" y="282" width="58" height="20" rx="4" />
      <rect className="drawing__flat" x="362" y="283" width="18" height="18" />
      <rect {...part('DPadUp', 'drawing__arm')} x="361" y="263" width="20" height="19" rx="4" />
      <rect {...part('DPadDown', 'drawing__arm')} x="361" y="302" width="20" height="19" rx="4" />
      <rect {...part('DPadLeft', 'drawing__arm')} x="342" y="282" width="19" height="20" rx="4" />
      <rect {...part('DPadRight', 'drawing__arm')} x="381" y="282" width="19" height="20" rx="4" />
      <rect {...part('Keyboard')} x="360" y="347" width="22" height="10" rx="5" />
      <rect {...part('QuickAccess2')} x="360" y="366" width="22" height="10" rx="5" />
      <rect {...part('Guide')} x="396" y="136" width="22" height="10" rx="5" />
      <rect {...part('Select')} x="396" y="154" width="22" height="10" rx="5" />
      <rect {...part('QuickAccess')} x="862" y="136" width="22" height="10" rx="5" />
      <rect {...part('Start')} x="862" y="154" width="22" height="10" rx="5" />
      {([['West', 909, 184, 'Y'], ['North', 885, 208, 'X'], ['East', 933, 208, 'B'], ['South', 909, 232, 'A']] as const).map(([id, x, y, name]) => (
        <g key={id}>
          <circle {...part(id)} cx={x} cy={y} r="12.5" />
          <text className="drawing__name" x={x} y={y}>{name}</text>
        </g>
      ))}
      <circle {...part('RStick')} cx="909" cy="292" r="30" />
      <circle {...part('RightStick', 'drawing__cap')} cx="909" cy="292" r="18" />
      <rect {...part('Pad', 'drawing__pad')} x="887" y="342" width="44" height="44" rx="5" />

      {([['Left', 'LeftTrigger', 'LeftBumper', 385, 369, 'LT', 'LB'], ['Right', 'RightTrigger', 'RightBumper', 895, 911, 'RT', 'RB']] as const)
        .map(([side, trigger, bumper, from, to, high, low]) => (
          <g key={side} transform={`translate(${to} 108) scale(0.9) translate(${-from} -108)`}>
            <path {...part(trigger)} d={TRIGGER} transform={side === 'Right' ? 'translate(510 0)' : undefined} />
            <text className="drawing__name" x={from} y="56">{high}</text>
            <rect {...part(bumper)} x={from - 45} y="86" width="90" height="22" rx="11" />
            <text className="drawing__name" x={from} y="97">{low}</text>
          </g>
        ))}
      </g>

      <Line line={VOLUME} selected={selected} starts={starts} />
      <g className="drawing__lines">
        {LINES.map((line) => <Line key={line[0][0]} line={line} selected={selected} starts={starts} />)}
      </g>
    </svg>
  );
}
