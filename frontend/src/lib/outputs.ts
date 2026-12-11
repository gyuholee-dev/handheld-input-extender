// SPDX-License-Identifier: GPL-3.0-only
// How an output reads on screen.
import type { Catalog, Output, Region } from '@/api/types';
import { t } from '@/locales';

export function outputLabel(output: Output, catalog: Catalog): string {
  if (output.type === 'none' || !output.key) return t.outputs.none;
  if (output.type === 'gamepad' && output.key === 'GUIDE') return t.required.GUIDE;
  return catalog[output.type].find((entry) => entry.key === output.key)?.label ?? output.key;
}

/** What a region says: its own label, else what it does. */
export function regionLabel(region: Region, catalog: Catalog): string {
  if (region.label) return region.label;
  if (region.type === 'button') return region.outputs.map((o) => outputLabel(o, catalog)).join(' + ');
  if (region.type === 'stick') return t.analog[region.stick];
  if (region.type === 'slider') return t.analog[region.trigger];
  return t.touch.kinds.page;
}
