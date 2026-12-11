// SPDX-License-Identifier: GPL-3.0-only
// Profiles as files, and where in them a layer's mappings are.
import type { Mappings, Output, Profile, ProfileBody, Region } from '@/api/types';

export const emptyBody = (name: string): ProfileBody => ({
  name, buttons: {}, wheel: {}, analogs: {}, analog_buttons: {}, regions: [], layers: [], overlay: { color: '#5c8df6', opacity: 0.35, labels: true },
});

export const bodyOf = ({ id: _id, ...body }: Profile): ProfileBody => body;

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

/** Where mappings are: the profile itself, or one of its layers. */
export const scopeOf = (profile: Profile, layerId?: string | null): Mappings => profile.layers.find((layer) => layer.id === layerId) ?? profile;
