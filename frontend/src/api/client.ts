// SPDX-License-Identifier: GPL-3.0-only
// What the app needs from the daemon. The mockup uses mock.ts; the real client speaks HTTP.
import type { Info, Profile, ProfileBody, Settings } from './types';

export interface Api {
  info(): Promise<Info>;
  profiles(): Promise<Profile[]>;
  createProfile(body: ProfileBody): Promise<Profile>;
  saveProfile(profile: Profile): Promise<Profile>;
  deleteProfile(id: string): Promise<void>;
  settings(): Promise<Settings>;
  setDefaultProfile(id: string): Promise<Settings>;
}
