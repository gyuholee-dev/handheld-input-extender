// SPDX-License-Identifier: GPL-3.0-only
// The buttons: a picture of the device with the inputs around it (wide), above two columns (narrow), or as sections (phone).
// All three are the same elements; the style sheet places them.
import { useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Icon } from '@/components/Icon';
import { useActive } from '@/lib/active';
import { lineStarts, type BoardLayout } from '@/lib/boardLayout';
import { useWideLayout } from '@/lib/wideLayout';
import { fill, t } from '@/locales';
import { currentProfile, useAppStore } from '@/stores/appStore';
import { Block, entryOf } from './Blocks';
import { Drawing } from './Drawing';

/** the layout as the variables of the style sheet */
function placed({ unit, block, device, edge, rows, head, inner, pictureLeft, pictureTop, volumeTop }: BoardLayout): CSSProperties {
  const px = { u: unit, bw: block, d: device, edge, head, inner, 'pic-left': pictureLeft, 'pic-top': pictureTop, 'volume-top': volumeTop, ...Object.fromEntries(rows.map((top, row) => [`row${row}`, top])) };
  return Object.fromEntries(Object.entries(px).map(([name, value]) => [`--${name}`, `${value}px`])) as CSSProperties;
}

type Title = keyof typeof t.map;
/** name of the group in the style sheet, its heading, its inputs; `cells`: two by two, icons only */
interface Group { name: string; title: Title; ids: string[]; cells?: boolean }

const LEFT: Group[] = [
  { name: 'lshoulders', title: 'shoulders', ids: ['LeftTrigger', 'LeftBumper'] },
  { name: 'lsystem', title: 'system', ids: ['Guide', 'Select'] },
  { name: 'lstick', title: 'stick', ids: ['LStick', 'LeftStick'] },
  { name: 'dpad', title: 'dpad', ids: ['DPadUp', 'DPadDown', 'DPadLeft', 'DPadRight'], cells: true },
  { name: 'lsystem2', title: 'system', ids: ['Keyboard', 'QuickAccess2'] },
];
const RIGHT: Group[] = [
  { name: 'rshoulders', title: 'shoulders', ids: ['RightTrigger', 'RightBumper'] },
  { name: 'rsystem', title: 'system', ids: ['QuickAccess', 'Start'] },
  { name: 'face', title: 'face', ids: ['North', 'West', 'South', 'East'], cells: true },
  { name: 'rstick', title: 'stick', ids: ['RStick', 'RightStick'] },
  { name: 'pad', title: 'pad', ids: ['Pad', 'Wheel'] },
];
const EXTRA: Group[] = [
  { name: 'lpaddles', title: 'leftPaddle', ids: ['LeftPaddle1', 'LeftPaddle2'] },
  { name: 'rpaddles', title: 'rightPaddle', ids: ['RightPaddle1', 'RightPaddle2'] },
  { name: 'sides', title: 'side', ids: ['LeftStickTouch', 'RightStickTouch'] },
];

/** A part with a heading that the phone can fold away. */
function Section({ name, title, children }: { name: string; title: string; children: ReactNode }) {
  const [folded, setFolded] = useState(false);
  return (
    <section className={`board__section board__section--${name}${folded ? ' is-folded' : ''}`}>
      <div className="board__head">
        <h2>{title}</h2>
        <button className="iconbutton board__fold" aria-label={fill(t.map.fold, { name: title })} aria-expanded={!folded} onClick={() => setFolded(!folded)}>
          <Icon name="chevronUp" />
        </button>
      </div>
      <div className="board__groups">{children}</div>
    </section>
  );
}

export function ButtonsView() {
  const profile = useAppStore((s) => currentProfile(s)!);
  const layer = useAppStore((s) => s.layer);
  const device = useAppStore((s) => s.info!.device);
  const catalog = useAppStore((s) => s.info!.outputs);
  const { setTab } = useAppStore.getState();
  const selected = useActive((s) => s.input);
  const board = useRef<HTMLDivElement>(null);

  const wide = useWideLayout();

  // from the picture to the block of that part; where the page scrolls (narrow), the block is brought into view
  const pick = (id: string) => {
    const block = board.current?.querySelector<HTMLElement>(`[data-input="${id}"]`);
    block?.focus({ preventScroll: true });
    block?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const current = profile.layers.find((l) => l.id === layer)?.id ?? null;
  const group = ({ name, title, ids, cells }: Group) => {
    const entries = ids.map((id) => entryOf(id, profile, current, device)).filter((entry) => !!entry);
    if (!entries.length) return null;
    return (
      <div key={name} className={`board__group board__group--${name}`}>
        <h3>{t.map[title]}</h3>
        {/* in a low window the groups have no names, only the two hands */}
        {name === 'lshoulders' && <h3 className="board__title">{t.map.left}</h3>}
        {name === 'rshoulders' && <h3 className="board__title">{t.map.right}</h3>}
        <div className={cells ? 'board__cells' : 'board__list'}>
          {entries.map((entry) => <Block key={entry.id} entry={entry} cell={cells} />)}
        </div>
      </div>
    );
  };

  return (
    <div className={wide && !wide.layout.named ? 'board board--nameless' : 'board'} ref={board} style={wide ? placed(wide.layout) : undefined}>
      <Section name="volume" title={t.map.volume}>
        <div className="board__volume">
          {['VolumeDown', 'VolumeUp'].map((id) => {
            const entry = entryOf(id, profile, current, device);
            return entry && <Block key={id} entry={entry} />;
          })}
        </div>
      </Section>
      <div className="board__picture">
        <Drawing selected={selected} regions={device.has_touch ? profile.regions : null} catalog={catalog} pick={pick} editTouch={() => setTab('touch')} starts={wide ? lineStarts(wide.layout, wide.width) : null} />
      </div>
      <div className="board__scroll">
        <Section name="left" title={t.map.left}>{LEFT.map(group)}</Section>
        <Section name="right" title={t.map.right}>{RIGHT.map(group)}</Section>
        <Section name="extra" title={t.map.extra}>{EXTRA.map(group)}</Section>
      </div>
    </div>
  );
}
