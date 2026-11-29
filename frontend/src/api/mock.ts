// SPDX-License-Identifier: GPL-3.0-only
// A daemon that lives in the page: sample data for the mockup, gone on reload.
import type { Api } from './client';
import fixture from './fixture.json';
import { PASSTHROUGH_ID, type Info, type Profile, type Settings } from './types';

const look = { color: '#5c8df6', opacity: 0.35, labels: true };

const sample: Profile[] = [
  { id: PASSTHROUGH_ID, name: '통과', buttons: {}, wheel: {}, regions: [], overlay: look },
  {
    id: 'action-game',
    name: '액션 게임',
    buttons: { LeftPaddle1: { type: 'gamepad', key: 'A' }, RightPaddle2: { type: 'gamepad', key: 'QUICK' } },
    wheel: { up: { type: 'gamepad', key: 'DPAD_UP' }, down: { type: 'gamepad', key: 'DPAD_DOWN' } },
    regions: [
      { id: 'r1', x: 0, y: 0.7, w: 0.125, h: 0.2, output: { type: 'keyboard', key: 'KeyEsc' }, label: '메뉴' },
      { id: 'r2', x: 0.875, y: 0.7, w: 0.125, h: 0.2, output: { type: 'gamepad', key: 'Y' }, label: null },
    ],
    overlay: look,
  },
];

export function createMockApi(): Api {
  let profiles = structuredClone(sample);
  const settings: Settings = {
    default_profile: PASSTHROUGH_ID,
    overlay: { enabled: true, mode: 'always', hide_delay_ms: 2000 },
    haptics: { enabled: true, strength: 'mid' },
    game_profiles: {},
  };
  let serial = 0;
  return {
    info: async () => structuredClone(fixture) as Info,
    profiles: async () => structuredClone(profiles),
    createProfile: async (body) => {
      const profile = { ...structuredClone(body), id: `profile-${Date.now()}-${++serial}` };
      profiles.push(profile);
      return structuredClone(profile);
    },
    saveProfile: async (profile) => {
      profiles = profiles.map((p) => (p.id === profile.id ? structuredClone(profile) : p));
      return structuredClone(profile);
    },
    deleteProfile: async (id) => {
      profiles = profiles.filter((p) => p.id !== id);
      if (settings.default_profile === id) settings.default_profile = PASSTHROUGH_ID;
    },
    settings: async () => structuredClone(settings),
    subscribe: () => () => {},      // nothing changes behind the page's back
    setDefaultProfile: async (id) => {
      settings.default_profile = id;
      return structuredClone(settings);
    },
  };
}
