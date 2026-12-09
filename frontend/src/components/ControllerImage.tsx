// SPDX-License-Identifier: GPL-3.0-only
// The controller with what each button sends, to see the profile at a glance. It only shows; the lists below edit.
import { GROUPED, GROUP_MEMBERS, SPOTS } from '@/lib/controller';
import { shortLabel } from '@/lib/profiles';
import { t } from '@/locales';
import { useAppStore } from '@/stores/appStore';

const ROW = 34;
const WIDTH = 170;

function Body() {
  return (
    <g>
      <rect className="pad__shoulder" x={244} y={14} width={86} height={14} rx={7} />
      <rect className="pad__shoulder" x={550} y={14} width={86} height={14} rx={7} />
      <rect className="pad__body" x={236} y={26} width={408} height={210} rx={70} />
      <circle className="pad__part" cx={300} cy={105} r={30} /><circle className="pad__cap" cx={300} cy={105} r={14} />
      <circle className="pad__part" cx={530} cy={195} r={30} /><circle className="pad__cap" cx={530} cy={195} r={14} />
      <path className="pad__part" d="M340 175h20v14h14v20h-14v14h-20v-14h-14v-20h14z" />
      {([[580, 78, 'Y'], [554, 105, 'X'], [606, 105, 'B'], [580, 132, 'A']] as const).map(([x, y, name]) => (
        <g key={name}><circle className="pad__part" cx={x} cy={y} r={13} /><text className="pad__letter" x={x} y={y + 4} textAnchor="middle">{name}</text></g>
      ))}
      <rect className="pad__part" x={394} y={112} width={26} height={14} rx={7} /><rect className="pad__part" x={460} y={112} width={26} height={14} rx={7} />
      <rect className="pad__part" x={425} y={160} width={30} height={30} rx={8} />
    </g>
  );
}

export function ControllerImage() {
  const device = useAppStore((s) => s.info!.device);
  const catalog = useAppStore((s) => s.info!.outputs);
  const profile = useAppStore((s) => s.draft!);

  const counts = { left: 0, right: 0 };
  const chips = SPOTS.flatMap((spot) => {
    const button = device.buttons.find((b) => b.source === spot.source);
    if (!button) return [];
    const members = GROUP_MEMBERS[spot.source] ?? [spot.source];
    const trigger = spot.source.endsWith('Trigger');
    const lists = members.map((member) => (trigger ? profile.analog_buttons[spot.source as 'LeftTrigger']?.outputs.pull : profile.buttons[member]) ?? []);
    const set = lists.some((list) => list.length);
    const text = set ? lists.flat().map((output) => shortLabel(output, catalog)).filter(Boolean).join(' + ') || t.outputs.none : t.buttons.reset;
    const y = 10 + counts[spot.side]++ * ROW;
    return [{ spot, y, set, text, name: GROUPED[spot.source] ?? button.label }];
  });

  return (
    <svg className="pad" viewBox="0 0 880 280" role="img" aria-label={t.controller.label}>
      <Body />
      {chips.map(({ spot, y }) => {
        const left = spot.side === 'left';
        return <path key={spot.source} className="pad__line" d={`M${left ? 180 : 700} ${y + 13}H${left ? 190 : 690} L${spot.at[0]} ${spot.at[1]}`} />;
      })}
      {chips.map(({ spot, y, set, text, name }) => {
        const x = spot.side === 'left' ? 10 : 700;
        return (
          <g key={spot.source} className={set ? 'pad__chip pad__chip--set' : 'pad__chip'}>
            <rect x={x} y={y} width={WIDTH} height={ROW - 8} rx={6} />
            <text x={x + 10} y={y + 17}>{name}</text>
            <text x={x + WIDTH - 10} y={y + 17} textAnchor="end" className="pad__value">{text}</text>
          </g>
        );
      })}
    </svg>
  );
}
