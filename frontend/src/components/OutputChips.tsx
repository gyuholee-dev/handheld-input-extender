// SPDX-License-Identifier: GPL-3.0-only
// What an input sends, as icons and key caps.
import type { Catalog, Output } from '@/api/types';
import { OUTPUT_ICONS } from '@/lib/inputs';
import { outputLabel } from '@/lib/outputs';
import { Icon } from './Icon';

export function OutputChip({ output, catalog }: { output: Output; catalog: Catalog }) {
  const label = outputLabel(output, catalog);
  const percent = output.value && output.value < 1 ? <small>{Math.round(output.value * 100)}%</small> : null;
  if (output.type === 'none') return <span className="chip" title={label}>–</span>;
  if (output.type === 'keyboard') return <span className="chip"><kbd className="keycap">{label}</kbd></span>;
  const icon = output.type === 'gamepad' ? OUTPUT_ICONS[output.key!] : undefined;
  if (icon) return <span className="chip"><Icon name={icon} label={label} />{percent}</span>;
  if (output.type === 'mouse') return <span className="chip"><Icon name="mouse" /><span className="chip__text">{label}</span></span>;
  return <span className="chip"><span className="chip__text">{label}</span>{percent}</span>;
}

/** Up to two of the outputs that are sent together, and how many more there are. */
export function OutputChips({ outputs, catalog }: { outputs: Output[]; catalog: Catalog }) {
  if (!outputs.length) return <span className="chips"><span className="chip">–</span></span>;
  return (
    <span className="chips">
      {outputs.slice(0, 2).map((output) => <OutputChip key={`${output.type}:${output.key}`} output={output} catalog={catalog} />)}
      {outputs.length > 2 && <span className="chip">+{outputs.length - 2}</span>}
    </span>
  );
}
