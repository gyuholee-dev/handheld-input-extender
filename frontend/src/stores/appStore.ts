// SPDX-License-Identifier: GPL-3.0-only
// What the daemon holds (profiles, settings, state) and what of it is on screen. Every change is saved at once: the screen
// shows it right away, and saves of one profile follow each other so that the last change is the one that stays.
import { create } from 'zustand';
import type { Api, LogLine } from '@/api/client';
import { PASSTHROUGH_ID, type DaemonState, type Info, type Profile, type ProfileBody, type Settings, type SettingsPatch } from '@/api/types';
import { emptyBody } from '@/lib/profiles';
import { t } from '@/locales';

export type Tab = 'buttons' | 'sticks' | 'triggers' | 'touch' | 'gyro' | 'overlay' | 'extensions';
export type DrawerName = 'profiles' | 'settings' | 'layers';

export interface Notice { id: number; key?: string; text: string; error: boolean; sticky: boolean }

interface AppState {
  api: Api | null;
  info: Info | null;
  profiles: Profile[];
  settings: Settings | null;
  daemon: DaemonState | null;
  /** null until the daemon has answered or failed to */
  connected: boolean | null;
  line: LogLine | null;
  /** the profile on screen (editing it does not put it into use) */
  editing: string;
  /** the layer on screen; null: the profile's own mappings */
  layer: string | null;
  tab: Tab;
  drawer: DrawerName | null;
  /** what the user has to know (components/Notices.tsx): the last one is shown */
  notices: Notice[];

  start: (api: Api) => Promise<void>;
  received: (state: DaemonState | null) => void;
  show: (id: string) => void;
  setTab: (tab: Tab) => void;
  setLayer: (layer: string | null) => void;
  setDrawer: (drawer: DrawerName | null) => void;
  /** an error stays until it is closed, the rest goes by itself; one with a `key` takes the place of an earlier one with it */
  notify: (text: string, how?: { error?: boolean; key?: string }) => void;
  dismiss: (idOrKey: number | string) => void;
  edit: (change: (profile: Profile) => void) => void;
  create: (body?: ProfileBody) => Promise<void>;
  remove: (id: string) => Promise<void>;
  rename: (id: string, name: string) => void;
  updateSettings: (patch: SettingsPatch) => Promise<void>;
  activate: (id: string) => Promise<void>;
}

let noticeId = 0;

const uniqueName = (name: string, profiles: Profile[]) => {
  const used = new Set(profiles.map((p) => p.name));
  let candidate = name.slice(0, 40);
  for (let n = 2; used.has(candidate); n++) candidate = `${name.slice(0, 36)} ${n}`;
  return candidate;
};

export const useAppStore = create<AppState>((set, get) => {
  const waiting = new Map<string, Profile>(); // changed and not sent yet
  const sending = new Set<string>();

  const failed = (error: unknown) => get().notify(error instanceof Error ? error.message : String(error), { error: true });

  /** Takes what the daemon holds; a profile that is still being saved stays as it is here. */
  const load = async (again = false) => {
    const { api } = get();
    if (!api) return;
    const [info, stored, settings] = await Promise.all([(!again && get().info) || api.info(), api.profiles(), api.settings()]);
    const profiles = stored.map((p) => (waiting.has(p.id) || sending.has(p.id) ? get().profiles.find((own) => own.id === p.id) ?? p : p));
    set({ info, profiles, settings });
  };

  const send = async (id: string) => {
    const { api } = get();
    if (!api || sending.has(id)) return;
    sending.add(id);
    let refused: unknown;
    while (waiting.has(id)) {
      const profile = waiting.get(id)!;
      waiting.delete(id);
      try {
        await api.saveProfile(profile);
      } catch (error) {
        refused = error;
        waiting.delete(id);
      }
    }
    sending.delete(id);
    if (refused) {
      failed(refused);
      await load().catch(() => {}); // what was not taken is not shown as if it were
    }
  };

  const store = (profile: Profile) => {
    set({ profiles: get().profiles.map((p) => (p.id === profile.id ? profile : p)) });
    waiting.set(profile.id, profile);
    void send(profile.id);
  };

  return {
    api: null, info: null, profiles: [], settings: null, daemon: null, connected: null, line: null,
    editing: '', layer: null, tab: 'buttons', drawer: null, notices: [],

    start: async (api) => {
      set({ api });
      try {
        await load();
        set({ connected: true });
      } catch (error) {
        failed(error);
      }
    },
    received: (daemon) => {
      if (!daemon) {
        // told once, when it is lost: the bridge says so again at every retry
        if (get().connected !== false) get().notify(t.footer.disconnected, { error: true, key: 'disconnected' });
        set({ connected: false });
        return;
      }
      // a daemon that was gone may be another version now: what it says about itself is asked again
      const again = !get().connected;
      const before = get().daemon?.error;
      get().dismiss('disconnected');
      if (!daemon.error) get().dismiss('daemon');
      else if (daemon.error !== before) get().notify(`${t.footer.daemonError} ${daemon.error}`, { error: true, key: 'daemon' });
      set({ daemon, connected: true, editing: get().editing || daemon.active_profile });
      void load(again).catch(failed);
    },
    show: (editing) => set({ editing, layer: null }),
    setTab: (tab) => set({ tab }),
    setLayer: (layer) => set({ layer }),
    setDrawer: (drawer) => set({ drawer }),
    // what would go by itself is dropped when something newer comes
    notify: (text, { error = false, key } = {}) => set((s) => ({
      notices: [...s.notices.filter((n) => n.sticky && (!key || n.key !== key)), { id: ++noticeId, key, text, error, sticky: error }],
    })),
    dismiss: (which) => set((s) => (s.notices.some((n) => n.id === which || n.key === which)
      ? { notices: s.notices.filter((n) => n.id !== which && n.key !== which) } : s)),
    edit: (change) => {
      const current = currentProfile(get());
      if (!current || current.id === PASSTHROUGH_ID) return;
      const next = structuredClone(current);
      change(next);
      if (JSON.stringify(next) !== JSON.stringify(current)) store(next);
    },
    rename: (id, name) => {
      const profile = get().profiles.find((p) => p.id === id);
      const next = name.trim();
      if (profile && id !== PASSTHROUGH_ID && next && next !== profile.name) store({ ...profile, name: next.slice(0, 40) });
    },
    create: async (body) => {
      const { api } = get();
      if (!api) return;
      try {
        const base = body ?? emptyBody(t.profiles.untitled);
        const created = await api.createProfile({ ...base, name: uniqueName(base.name, get().profiles) });
        set({ profiles: [...get().profiles.filter((p) => p.id !== created.id), created], editing: created.id, layer: null });
      } catch (error) {
        failed(error);
      }
    },
    remove: async (id) => {
      const { api } = get();
      if (!api) return;
      try {
        waiting.delete(id);
        await api.deleteProfile(id);
        await load();
        if (get().editing === id) set({ editing: get().settings?.default_profile ?? PASSTHROUGH_ID, layer: null });
      } catch (error) {
        failed(error);
      }
    },
    updateSettings: async (patch) => {
      const { api } = get();
      if (!api) return;
      try {
        set({ settings: await api.updateSettings(patch) });
      } catch (error) {
        failed(error);
      }
    },
    activate: async (id) => {
      const { api } = get();
      try {
        await api?.activate(id);
      } catch (error) {
        failed(error);
      }
    },
  };
});

export const currentProfile = (s: Pick<AppState, 'profiles' | 'editing'>): Profile | undefined =>
  s.profiles.find((p) => p.id === s.editing) ?? s.profiles[0];
