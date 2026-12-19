// SPDX-License-Identifier: GPL-3.0-only
// The real daemon, reached through the desktop shell (window.hix, see electron/preload.cjs).
import { flushLog, log } from '@/lib/logger';
import { t } from '@/locales';
import type { Api, LogLine } from './client';
import type { CaptureEvent, DaemonState, Info, Profile, ProfileBody, Settings } from './types';

export interface DesktopOptions { autostart: boolean; tray: boolean }

export interface Bridge {
  /** what only the desktop app has: starting with the desktop session, minimising into the tray */
  desktop?: { options: () => Promise<DesktopOptions>; set: (patch: Partial<DesktopOptions>) => Promise<DesktopOptions> };
  /** the window's own buttons, in the desktop app only */
  win?: { minimize: () => void; maximize: () => void; close: () => void };
  request: (method: string, path: string, body?: unknown) => Promise<{ status: number; data: unknown }>;
  /** `logged` gets the last info line of the daemon's log, now and after every new one. */
  subscribe: (listener: (state: unknown) => void, logged?: (line: LogLine) => void) => () => void;
  /** Holds the stream of button presses until stopped; `listener(null)` when it ends by itself. */
  capture: (listener: (event: unknown) => void) => () => void;
}

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

export function createHttpApi(bridge: Bridge): Api {
  async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const { status, data } = await bridge.request(method, path, body);
    if (status >= 200 && status < 300) return data as T;
    log('warn', `${method} ${path} answered ${status}`);
    throw new ApiError(status === 0 ? t.footer.disconnected : `${t.footer.refused} (${status})`, status);
  }
  const withoutId = ({ id: _id, ...body }: Profile): ProfileBody => body;
  return {
    info: () => call<Info>('GET', '/api/info'),
    profiles: () => call<Profile[]>('GET', '/api/profiles'),
    createProfile: (body) => call<Profile>('POST', '/api/profiles', body),
    saveProfile: (profile) => call<Profile>('PUT', `/api/profiles/${profile.id}`, withoutId(profile)),
    deleteProfile: (id) => call<void>('DELETE', `/api/profiles/${id}`),
    settings: () => call<Settings>('GET', '/api/settings'),
    updateSettings: (patch) => call<Settings>('PATCH', '/api/settings', patch),
    // what the screen shows is what is in use: in a game with its own profile, the choice becomes that profile
    activate: async (id) => { await call('POST', '/api/state/activate', { profile_id: id, reassign: true }); },
    exportLog: async () => (await call<{ path: string }>('POST', '/api/log/export', {})).path,
    capture: (told) => bridge.capture((event) => told(event as CaptureEvent | null)),
    subscribe: (changed, logged) => {
      let was: boolean | undefined;
      return bridge.subscribe((state) => {
        const connected = state !== null;
        if (connected !== was) {
          was = connected;
          log(connected ? 'info' : 'warn', connected ? 'Connected to daemon' : 'Lost the daemon');
          if (connected) void flushLog();
        }
        changed(state as DaemonState | null);
      }, logged);
    },
  };
}
