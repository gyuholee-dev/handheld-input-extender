// SPDX-License-Identifier: GPL-3.0-only
// The buttons: a picture of the device with the inputs around it (wide), above two columns (narrow), or as sections (phone).
// All three are the same elements; the style sheet places them.
import { useRef, useState, type ReactNode } from 'react';
import { Icon } from '@/components/Icon';
import { scopeOf } from '@/lib/profiles';
import { fill, t } from '@/locales';
import { currentProfile, useAppStore } from '@/stores/appStore';
import { confirm } from '@/stores/dialogStore';
import { Block, entryOf } from './Blocks';
import { Drawing } from './Drawing';

type Title = keyof typeof t.map;
/** name of the group in the style sheet, its heading, its inputs; `cells`: two by two, icons only */
interface Group { name: string; title: Title; ids: string[]; cells?: boolean }

const LEFT: Group[] = [
  { name: 'lshoulders', title: 'shoulders', ids: ['LeftTrigger', 'LeftBumper'] },
  { name: 'lsystem', title: 'system', ids: ['Guide', 'Select'] },
  { name: 'lstick', title: 'stick', ids: ['LStick', 'LeftStick'] },
  { name: 'dpad', title: 'dpad', ids: ['DPadLeft', 'DPadUp', 'DPadDown', 'DPadRight'], cells: true },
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
  const { edit, setTab } = useAppStore.getState();
  const [selected, setSelected] = useState<string | null>(null);
  const board = useRef<HTMLDivElement>(null);

  // from the picture to the block of that part; where the page scrolls (narrow), the block is brought into view
  const pick = (id: string) => {
    const block = board.current?.querySelector<HTMLElement>(`[data-input="${id}"]`);
    block?.focus({ preventScroll: true });
    block?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  };

  const current = profile.layers.find((l) => l.id === layer)?.id ?? null;
  const scope = scopeOf(profile, current);
  const changed = Object.keys(scope.buttons).length + Object.keys(scope.wheel).length
    + (scope.analog_buttons.LeftTrigger ? 1 : 0) + (scope.analog_buttons.RightTrigger ? 1 : 0) > 0;

  const group = ({ name, title, ids, cells }: Group) => {
    const entries = ids.map((id) => entryOf(id, profile, current, device)).filter((entry) => !!entry);
    if (!entries.length) return null;
    return (
      <div key={name} className={`board__group board__group--${name}`}>
        <h3>{t.map[title]}</h3>
        <div className={cells ? 'board__cells' : 'board__list'}>
          {entries.map((entry) => <Block key={entry.id} entry={entry} cell={cells} select={setSelected} />)}
        </div>
      </div>
    );
  };

  const reset = async () => {
    if (!(await confirm(current ? t.defaults.layerConfirm : t.defaults.confirm))) return;
    edit((d) => {
      const mine = scopeOf(d, current);
      mine.buttons = {};
      mine.wheel = {};
      delete mine.analog_buttons.LeftTrigger;
      delete mine.analog_buttons.RightTrigger;
    });
  };

  return (
    <div className="board" ref={board}>
      <Section name="volume" title={t.map.volume}>
        <div className="board__volume">
          {['VolumeDown', 'VolumeUp'].map((id) => {
            const entry = entryOf(id, profile, current, device);
            return entry && <Block key={id} entry={entry} select={setSelected} />;
          })}
        </div>
      </Section>
      <div className="board__picture">
        <Drawing selected={selected} regions={device.has_touch ? profile.regions : null} catalog={catalog} pick={pick} editTouch={() => setTab('touch')} />
      </div>
      <div className="board__scroll">
        <Section name="left" title={t.map.left}>{LEFT.map(group)}</Section>
        <Section name="right" title={t.map.right}>{RIGHT.map(group)}</Section>
        <Section name="extra" title={t.map.extra}><div className="board__card" />{EXTRA.map(group)}</Section>
        <div className="board__reset">
          <button disabled={!changed} onClick={reset}><Icon name="restore" /><span>{t.defaults.button}</span></button>
        </div>
      </div>
    </div>
  );
}
