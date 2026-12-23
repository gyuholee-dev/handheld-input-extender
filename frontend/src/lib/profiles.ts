// SPDX-License-Identifier: GPL-3.0-only
// A new profile, and where in a profile a layer's mappings are.
import type { Mappings, Profile, ProfileBody } from '@/api/types';

export const emptyBody = (name: string): ProfileBody => ({
  name, buttons: {}, wheel: {}, analogs: {}, analog_buttons: {}, regions: [], layers: [], overlay: { color: '#5c8df6', opacity: 0.35, labels: true },
});

/** Where mappings are: the profile itself, or one of its layers. */
export const scopeOf = (profile: Profile, layerId?: string | null): Mappings => profile.layers.find((layer) => layer.id === layerId) ?? profile;
