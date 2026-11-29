// SPDX-License-Identifier: GPL-3.0-only
import { useRef } from 'react';
import { PASSTHROUGH_ID } from '@/api/types';
import { Icon } from '@/components/common/Icon';
import { parseProfileFile } from '@/lib/profiles';
import { t } from '@/locales';
import { isDirty, useAppStore } from '@/stores/appStore';
import { confirm } from '@/stores/dialogStore';

/** True when nothing would be lost, or the user agrees to lose it. */
export const mayLeave = async () => !isDirty(useAppStore.getState()) || confirm(t.dialog.discard);

export function ProfileList() {
  const profiles = useAppStore((s) => s.profiles);
  const selected = useAppStore((s) => s.selected);
  const defaultProfile = useAppStore((s) => s.settings?.default_profile);
  const { select, create } = useAppStore.getState();
  const file = useRef<HTMLInputElement>(null);

  const importFile = async (chosen: File) => {
    try {
      const body = parseProfileFile(await chosen.text());
      if (await mayLeave()) await create(body);
    } catch {
      useAppStore.setState({ status: t.dialog.importFail });
    }
  };

  return (
    <aside className="profiles">
      <span className="ti">{t.profiles.title}</span>
      <ul>
        {profiles.map((profile) => (
          <li key={profile.id}>
            <button
              className={profile.id === selected ? 'on' : undefined}
              onClick={async () => profile.id !== selected && (await mayLeave()) && select(profile.id)}
            >
              <span className="profiles__name">{profile.name}</span>
              {profile.id === defaultProfile && <span className="badge badge--accent">{t.profiles.isDefault}</span>}
              {profile.id === PASSTHROUGH_ID && <span className="badge">{t.profiles.builtin}</span>}
            </button>
          </li>
        ))}
      </ul>
      <div className="profiles__actions">
        <button onClick={async () => (await mayLeave()) && create()}><Icon name="add" /><span>{t.profiles.new}</span></button>
        <button onClick={() => file.current!.click()}><Icon name="file_upload" /><span>{t.profiles.import}</span></button>
        <input
          ref={file} type="file" accept=".json,application/json" hidden
          onChange={(e) => { const chosen = e.target.files?.[0]; e.target.value = ''; if (chosen) void importFile(chosen); }}
        />
      </div>
    </aside>
  );
}
