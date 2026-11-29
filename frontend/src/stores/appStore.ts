// SPDX-License-Identifier: GPL-3.0-only
// What the daemon holds (profiles, settings) and the profile being edited. Edits stay in `draft` until they are saved.
import { create } from 'zustand';
import type { Api } from '@/api/client';
import { PASSTHROUGH_ID, type Info, type Profile, type ProfileBody, type Settings } from '@/api/types';
import { bodyOf, emptyBody } from '@/lib/profiles';
import { t } from '@/locales';

export type Tab = 'buttons' | 'touch' | 'wheel' | 'overlay';

interface AppState {
  api: Api | null;
  info: Info | null;
  profiles: Profile[];
  settings: Settings | null;
  selected: string;
  draft: Profile | null;
  tab: Tab;
  connected: boolean;
  status: string;

  start: (api: Api) => Promise<void>;
  select: (id: string) => void;
  setTab: (tab: Tab) => void;
  edit: (change: (draft: Profile) => void) => void;
  revert: () => void;
  save: () => Promise<void>;
  create: (body?: ProfileBody) => Promise<void>;
  remove: (id: string) => Promise<void>;
  makeDefault: (id: string) => Promise<void>;
}

export const isDirty = (s: Pick<AppState, 'draft' | 'profiles'>) =>
  !!s.draft && JSON.stringify(s.draft) !== JSON.stringify(s.profiles.find((p) => p.id === s.draft!.id));

const uniqueName = (name: string, profiles: Profile[]) => {
  const used = new Set(profiles.map((p) => p.name));
  let candidate = name.slice(0, 40);
  for (let n = 2; used.has(candidate); n++) candidate = `${name.slice(0, 36)} ${n}`;
  return candidate;
};

export const useAppStore = create<AppState>((set, get) => {
  /** Runs a request and shows what went wrong in the footer. */
  const request = async (job: (api: Api) => Promise<void>) => {
    const { api } = get();
    if (!api) return;
    try {
      await job(api);
      set({ connected: true });
    } catch (error) {
      console.error(error);
      set({ status: error instanceof Error ? error.message : String(error) });
    }
  };
  const open = (id: string, profiles: Profile[]) => {
    const profile = profiles.find((p) => p.id === id) ?? profiles[0];
    return { selected: profile.id, draft: structuredClone(profile) };
  };

  return {
    api: null, info: null, profiles: [], settings: null, selected: PASSTHROUGH_ID, draft: null,
    tab: 'buttons', connected: false, status: '',

    start: async (api) => {
      set({ api });
      await request(async () => {
        const [info, profiles, settings] = await Promise.all([api.info(), api.profiles(), api.settings()]);
        set({ info, profiles, settings, ...open(get().selected, profiles) });
      });
    },
    select: (id) => set({ ...open(id, get().profiles), status: '' }),
    setTab: (tab) => set({ tab }),
    edit: (change) => {
      const { draft } = get();
      if (!draft || draft.id === PASSTHROUGH_ID) return;
      const next = structuredClone(draft);
      change(next);
      set({ draft: next, status: '' });
    },
    revert: () => set({ ...open(get().selected, get().profiles) }),
    save: () => request(async (api) => {
      const { draft } = get();
      if (!draft) return;
      const saved = await api.saveProfile({ ...draft, name: draft.name.trim() || t.profiles.untitled });
      const profiles = get().profiles.map((p) => (p.id === saved.id ? saved : p));
      set({ profiles, ...open(saved.id, profiles), status: t.editor.saved });
    }),
    create: (body) => request(async (api) => {
      const base = body ?? emptyBody(t.profiles.untitled);
      const created = await api.createProfile({ ...base, name: uniqueName(base.name, get().profiles) });
      const profiles = [...get().profiles, created];
      set({ profiles, ...open(created.id, profiles) });
    }),
    remove: (id) => request(async (api) => {
      await api.deleteProfile(id);
      const [profiles, settings] = await Promise.all([api.profiles(), api.settings()]);
      set({ profiles, settings, ...open(PASSTHROUGH_ID, profiles) });
    }),
    makeDefault: (id) => request(async (api) => set({ settings: await api.setDefaultProfile(id) })),
  };
});

export { bodyOf };
