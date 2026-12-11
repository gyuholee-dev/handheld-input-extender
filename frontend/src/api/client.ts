// SPDX-License-Identifier: GPL-3.0-only
// What the app needs from the daemon.
import type { Info, Profile, ProfileBody, Settings } from './types';

/** A line of the daemon's log: `time` in seconds. */
export interface LogLine { time: number; source: string; message: string }

export interface Api {
  info(): Promise<Info>;
  profiles(): Promise<Profile[]>;
  createProfile(body: ProfileBody): Promise<Profile>;
  saveProfile(profile: Profile): Promise<Profile>;
  deleteProfile(id: string): Promise<void>;
  settings(): Promise<Settings>;
  setDefaultProfile(id: string): Promise<Settings>;
  setTouchPanel(enabled: boolean): Promise<Settings>;
  /** `changed(true)` when something changed in the daemon, `changed(false)` when it cannot be reached. Returns the unsubscribe. */
  subscribe(changed: (connected: boolean) => void, logged?: (line: LogLine) => void): () => void;
}
