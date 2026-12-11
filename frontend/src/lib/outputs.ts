// SPDX-License-Identifier: GPL-3.0-only
// How an output reads on screen.
import type { Catalog, Output } from '@/api/types';
import { t } from '@/locales';

export function outputLabel(output: Output, catalog: Catalog): string {
  if (output.type === 'none' || !output.key) return t.outputs.none;
  if (output.type === 'gamepad' && output.key === 'GUIDE') return t.required.GUIDE;
  return catalog[output.type].find((entry) => entry.key === output.key)?.label ?? output.key;
}
