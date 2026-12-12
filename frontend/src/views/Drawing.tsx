// SPDX-License-Identifier: GPL-3.0-only
// The handheld seen from the front, in the coordinates of the wide layout (1280 x 648), with the lines from the blocks to
// its parts. The narrow window shows the part of it around the device; the blocks are laid over it in the same coordinates.
import type { MouseEvent } from 'react';
import type { Catalog, Region } from '@/api/types';
import { regionLabel } from '@/lib/outputs';
import { t } from '@/locales';

/** id of a block -> the points of its line (the last one is on the device) */
const LINES: [string[], string][] = [
  [['LeftTrigger', 'LeftBumper'], '231.5,84 268,84 331,84'],
  [['Guide', 'Select'], '231.5,204 268,204 318,150 396,150'],
  [['LStick', 'LeftStick'], '231.5,324 268,324 341,212'],
  [['DPadLeft', 'DPadUp', 'DPadDown', 'DPadRight'], '231.5,444 268,444 342,292'],
  [['Keyboard', 'QuickAccess2'], '231.5,564 268,564 360,361.5'],
  [['RightTrigger', 'RightBumper'], '1048.5,84 1012,84 949,84'],
  [['QuickAccess', 'Start'], '1048.5,204 1012,204 962,150 884,150'],
  [['North', 'West', 'South', 'East'], '1048.5,324 1012,324 946,208'],
  [['RStick', 'RightStick'], '1048.5,444 1012,444 939,292'],
  [['Pad', 'Wheel'], '1048.5,564 1012,564 968,364 931,364'],
  [['LeftPaddle1', 'LeftPaddle2', 'RightPaddle1', 'RightPaddle2', 'LeftStickTouch', 'RightStickTouch'], '640,490.5 640,414'],
];
const VOLUME: [string[], string] = [['VolumeDown', 'VolumeUp'], '640,77.5 640,103.5'];

/** the device lies this far lower than the blocks around it: the extension buttons' lower edge is the side blocks' */
const DROP = 14;

/**
 * Where the lines of the side blocks begin, in the coordinates of the picture. Wide, the three parts of the main each keep their
 * content in the middle with the same room on both sides of it (the blocks of the left, the device, the blocks of the right);
 * the device's room is half that of the blocks. What lies between a block and the window's edge is one room, between a block and
 * the device one and a half: the proportion is a result, not a rule. The more room the window gives (`span`: the width of the main in the units of the picture),
 * the further out they are and the longer the first stretch of the line runs. The device keeps its place; the line bends where
 * it always did.
 */
function edges(span: number): [number, number] {
  const BLOCK = 184;
  const room = (span - 2 * BLOCK - 660) / 5; // 2 x the blocks' room + the device's (half) on each side of the three parts
  const inner = 640 - span / 2 + room + BLOCK; // the inner edge of the left blocks
  return [inner - 0.5, 1280 - inner + 0.5];
}

function Line({ line: [ids, points], selected, span }: { line: [string[], string]; selected: string | null; span: number }) {
  const ends = points.split(' ');
  const [left, right] = edges(span);
  const start = Number(ends[0].split(',')[0]);
  if (start < 300) ends[0] = ends[0].replace(/^[^,]+/, String(left));
  else if (start > 980) ends[0] = ends[0].replace(/^[^,]+/, String(right));
  // what lies on the device went down with it; the first points, at the blocks, stay (a line of two points: its first only)
  for (let i = Math.min(2, ends.length - 1); i < ends.length; i++) {
    const [x, y] = ends[i].split(',');
    ends[i] = `${x},${Number(y) + DROP}`;
  }
  points = ends.join(' ');
  const [x1, y1] = ends[0].split(',');
  const [x2, y2] = ends[ends.length - 1].split(',');
  return (
    <g className={selected && ids.includes(selected) ? 'drawing__line is-on' : 'drawing__line'}>
      <polyline points={points} />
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
  /** the width of the main, in the units of the picture (1280 where the window just fits it) */
  span: number;
}

export function Drawing({ selected, regions, catalog, pick, editTouch, span }: Props) {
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

      <Line line={VOLUME} selected={selected} span={span} />
      <g className="drawing__lines">
        {LINES.map((line) => <Line key={line[1]} line={line} selected={selected} span={span} />)}
      </g>
    </svg>
  );
}
