// SPDX-License-Identifier: GPL-3.0-only
// The profiles. Choosing one puts it on screen to look at or change; it does not put it into use. The panel stays open
// whatever is done in it: the user closes it.
import { useRef, useState } from 'react';
import { PASSTHROUGH_ID, type Profile } from '@/api/types';
import { Icon } from '@/components/Icon';
import { Modal } from '@/components/Modal';
import { bodyOf, parseProfileFile } from '@/lib/profiles';
import { fill, t } from '@/locales';
import { currentProfile, useAppStore } from '@/stores/appStore';
import { confirm } from '@/stores/dialogStore';

function download(profile: Profile) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(bodyOf(profile), null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${profile.name.replace(/[\\/:*?"<>|]/g, '_')}.json`;
  link.click();
  URL.revokeObjectURL(url);
}

/** `local`: in the app on the device, the only place that may put a profile into use. */
export function ProfilesDrawer({ local }: { local: boolean }) {
  const profiles = useAppStore((s) => s.profiles);
  const shown = useAppStore((s) => currentProfile(s)?.id);
  const active = useAppStore((s) => s.daemon?.active_profile);
  const settings = useAppStore((s) => s.settings);
  const { show, setDrawer, create, remove, rename, activate, updateSettings, notify } = useAppStore.getState();
  const [open, setOpen] = useState<string | null>(null);
  const [naming, setNaming] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const close = () => setDrawer(null);
  const games = new Set(Object.values(settings?.game_profiles ?? {}));

  const importFile = async (chosen: File) => {
    try {
      await create(parseProfileFile(await chosen.text()));
    } catch {
      notify(t.profiles.importFail, { error: true });
    }
  };

  const named = (id: string, name: string) => {
    rename(id, name);
    setNaming(null);
  };

  const menu = (profile: Profile) => {
    const builtin = profile.id === PASSTHROUGH_ID;
    const item = (icon: string, label: string, run: () => void, disabled = false) => (
      <button className="menu__item" disabled={disabled} onClick={() => { setOpen(null); run(); }}><Icon name={icon} /><span>{label}</span></button>
    );
    return (
      <div className="menu profiles__menu">
        {local && item('play', t.profiles.use, () => void activate(profile.id), profile.id === active)}
        {item('pin', t.profiles.makeDefault, () => void updateSettings({ default_profile: profile.id }), profile.id === settings?.default_profile)}
        {!builtin && item('edit', t.profiles.rename, () => setNaming(profile.id))}
        {item('copy', t.profiles.duplicate, () => void create({ ...bodyOf(profile), name: `${profile.name} ${t.profiles.copySuffix}` }))}
        {item('download', t.profiles.export, () => download(profile))}
        {!builtin && item('trash', t.profiles.delete, () => void confirm(fill(t.profiles.deleteConfirm, { name: profile.name }), t.dialog.delete)
          .then(async (ok) => { if (ok) await remove(profile.id); }))}
      </div>
    );
  };

  return (
    <Modal side="left" title={t.profiles.title} onClose={close}>
      <ul className="profiles">
        {profiles.map((profile) => (
          <li key={profile.id}>
            <div className="profiles__row">
              {naming === profile.id ? (
                <input
                  className="profiles__input" aria-label={t.profiles.name} maxLength={40} defaultValue={profile.name} autoFocus
                  onBlur={(e) => named(profile.id, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') named(profile.id, e.currentTarget.value);
                    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setNaming(null); }
                  }}
                />
              ) : (
                <button className={profile.id === shown ? 'profiles__item is-on' : 'profiles__item'} aria-current={profile.id === shown} onClick={() => show(profile.id)}>
                  <span className="profiles__name">{profile.name}</span>
                  <span className="profiles__marks">
                    {profile.id === active && <span className="mark mark--use">{t.profiles.inUse}</span>}
                    {profile.id === settings?.default_profile && <span className="mark">{t.profiles.isDefault}</span>}
                    {games.has(profile.id) && <span className="mark">{t.profiles.game}</span>}
                    {profile.id === PASSTHROUGH_ID && <span className="mark">{t.profiles.builtin}</span>}
                  </span>
                </button>
              )}
              <button className="iconbutton" aria-label={t.profiles.more} aria-expanded={open === profile.id} onClick={() => setOpen(open === profile.id ? null : profile.id)}>
                <Icon name="more" />
              </button>
            </div>
            {open === profile.id && menu(profile)}
          </li>
        ))}
      </ul>
      <div className="profiles__actions">
        <button onClick={() => void create()}><Icon name="plus" /><span>{t.profiles.new}</span></button>
        <button onClick={() => file.current!.click()}><Icon name="upload" /><span>{t.profiles.import}</span></button>
        <input
          ref={file} type="file" accept=".json,application/json" hidden
          onChange={(e) => { const chosen = e.target.files?.[0]; e.target.value = ''; if (chosen) void importFile(chosen); }}
        />
      </div>
    </Modal>
  );
}
