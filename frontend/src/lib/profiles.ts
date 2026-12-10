// SPDX-License-Identifier: GPL-3.0-only
// Profiles as files, and the names of outputs.
import { t } from '@/locales';
import type { Catalog, Mappings, Output, Profile, ProfileBody, Region } from '@/api/types';

export const emptyBody = (name: string): ProfileBody => ({
  name, buttons: {}, wheel: {}, analogs: {}, analog_buttons: {}, regions: [], layers: [], overlay: { color: '#5c8df6', opacity: 0.35, labels: true },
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

/** The text on a region: its own label, or what it sends. */
export function regionLabel(region: Region, catalog: Catalog): string {
  if (region.label) return region.label;
  if (region.type === 'stick') return t.analog[region.stick];
  if (region.type === 'slider') return t.analog[region.trigger];
  if (region.type === 'page') return t.touch.kinds.page;
  return region.outputs.map((output) => shortLabel(output, catalog)).filter(Boolean).join(' + ');
}

const listed = <T,>(value: T | T[]): T[] => (Array.isArray(value) ? value : [value]);

/** The body of an exported profile file; throws when the text is not one. The daemon checks the details when it is stored.
 *  Files of the first version have one output per input, and regions without a type. */
export function parseProfileFile(text: string): ProfileBody {
  const data = JSON.parse(text) as Partial<ProfileBody>;
  if (!data || typeof data.name !== 'string' || !Array.isArray(data.regions)) throw new Error('not a profile');
  const base = emptyBody(data.name.slice(0, 40));
  const lists = (mapping: Record<string, Output | Output[]> = {}) => Object.fromEntries(Object.entries(mapping).map(([key, value]) => [key, listed(value)]));
  const regions = (data.regions as unknown as Record<string, unknown>[]).map((region) => {
    const { output, ...rest } = region;
    return (output ? { type: 'button', ...rest, outputs: listed(output as Output) } : { type: 'button', ...rest }) as unknown as Region;
  });
  return {
    ...base, buttons: lists(data.buttons), wheel: lists(data.wheel), analogs: data.analogs ?? {}, analog_buttons: data.analog_buttons ?? {}, regions,
    layers: (data.layers ?? []).map((layer) => ({ ...layer, buttons: lists(layer.buttons), wheel: lists(layer.wheel), analogs: layer.analogs ?? {}, analog_buttons: layer.analog_buttons ?? {} })),
    overlay: data.overlay ?? base.overlay,
  };
}

/** Where the buttons and the wheel are mapped: the profile itself, or one of its layers. */
export const scopeOf = (profile: Profile, layerId?: string): Mappings => (layerId ? profile.layers.find((layer) => layer.id === layerId)! : profile);
