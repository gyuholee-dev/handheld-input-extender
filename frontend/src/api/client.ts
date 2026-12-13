// SPDX-License-Identifier: GPL-3.0-only
// What the app needs from the daemon.
import type { CaptureEvent, DaemonState, Info, Profile, ProfileBody, Settings, SettingsPatch } from './types';

/** A line of the daemon's log: `time` in seconds. */
export interface LogLine { time: number; source: string; message: string }

export interface Api {
  info(): Promise<Info>;
  profiles(): Promise<Profile[]>;
  createProfile(body: ProfileBody): Promise<Profile>;
  saveProfile(profile: Profile): Promise<Profile>;
  deleteProfile(id: string): Promise<void>;
  settings(): Promise<Settings>;
  updateSettings(patch: SettingsPatch): Promise<Settings>;
  /** Uses a profile now. Only the app on the device may: web access does not switch. */
  activate(id: string): Promise<void>;
  /** Saves the logs in the downloads folder of the device and says where. */
  exportLog(): Promise<string>;
  /** While held, the device's buttons reach only `told`; `told(null)` when that ends by itself. Returns the release. */
  capture(told: (event: CaptureEvent | null) => void): () => void;
  /** `changed(state)` when something changed in the daemon, `changed(null)` when it cannot be reached. Returns the unsubscribe. */
  subscribe(changed: (state: DaemonState | null) => void, logged?: (line: LogLine) => void): () => void;
}
