// SPDX-License-Identifier: GPL-3.0-only
// Profiles as files, and the names of outputs.
import { t } from '@/locales';
import type { Catalog, Output, Profile, ProfileBody } from '@/api/types';

export const emptyBody = (name: string): ProfileBody => ({
  name, buttons: {}, wheel: {}, regions: [], overlay: { color: '#5c8df6', opacity: 0.35, labels: true },
});

export const bodyOf = ({ id: _id, ...body }: Profile): ProfileBody => body;

export function outputLabel(output: Output | undefined, catalog: Catalog): string {
  if (!output) return t.outputs.original;
  if (output.type === 'none') return t.outputs.none;
  const entry = catalog[output.type].find((item) => item.key === output.key);
  return `${t.outputs[output.type]} · ${entry?.label ?? output.key}`;
}

export function shortLabel(output: Output, catalog: Catalog): string {
  if (output.type === 'none') return '';
  return catalog[output.type].find((item) => item.key === output.key)?.label ?? String(output.key);
}

/** The body of an exported profile file; throws when the text is not one. The daemon checks the details when it is stored. */
export function parseProfileFile(text: string): ProfileBody {
  const data = JSON.parse(text) as Partial<ProfileBody>;
  if (!data || typeof data.name !== 'string' || !Array.isArray(data.regions)) throw new Error('not a profile');
  const base = emptyBody(data.name.slice(0, 40));
  return { ...base, buttons: data.buttons ?? {}, wheel: data.wheel ?? {}, regions: data.regions, overlay: data.overlay ?? base.overlay };
}
