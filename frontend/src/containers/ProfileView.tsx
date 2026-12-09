// SPDX-License-Identifier: GPL-3.0-only
import { PASSTHROUGH_ID } from '@/api/types';
import { ControllerImage } from '@/components/ControllerImage';
import { Icon } from '@/components/common/Icon';
import { bodyOf } from '@/lib/profiles';
import { fill, t } from '@/locales';
import { isDirty, useAppStore, type Tab } from '@/stores/appStore';
import { confirm } from '@/stores/dialogStore';
import { AnalogTab } from './AnalogTab';
import { ButtonsTab } from './ButtonsTab';
import { LayersTab } from './LayersTab';
import { mayLeave } from './ProfileList';
import { OverlayTab } from './OverlayTab';
import { TouchTab } from './TouchTab';
import { WheelTab } from './WheelTab';

export function ProfileView() {
  const draft = useAppStore((s) => s.draft!);
  const tab = useAppStore((s) => s.tab);
  const dirty = useAppStore(isDirty);
  const device = useAppStore((s) => s.info!.device);
  const isDefault = useAppStore((s) => s.settings?.default_profile === s.selected);
  const { setTab, edit, save, revert, create, remove, makeDefault } = useAppStore.getState();
  const builtin = draft.id === PASSTHROUGH_ID;

  const tabs: Tab[] = ['buttons', 'analog', 'layers', ...(device.has_touch ? ['touch' as const] : []), ...(device.has_wheel ? ['wheel' as const] : []),
    ...(device.has_touch ? ['overlay' as const] : [])];

  const exportFile = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(bodyOf(draft), null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${draft.name.replace(/[\\/:*?"<>|]/g, '_')}.json`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="profile">
      <div className="profile__head">
        <input
          className="profile__name" aria-label={t.profiles.name} value={draft.name} maxLength={40} disabled={builtin}
          onChange={(e) => edit((d) => { d.name = e.target.value; })}
        />
        <div className="profile__actions">
          <button onClick={() => makeDefault(draft.id)} disabled={isDefault}><Icon name="push_pin" /><span>{t.profiles.makeDefault}</span></button>
          <button onClick={async () => (await mayLeave()) && create({ ...bodyOf(draft), name: `${draft.name} ${t.profiles.copySuffix}` })}>
            <Icon name="content_copy" /><span>{t.profiles.duplicate}</span>
          </button>
          <button onClick={exportFile}><Icon name="file_download" /><span>{t.profiles.export}</span></button>
          <button disabled={builtin} onClick={async () => (await confirm(fill(t.dialog.deleteProfile, { name: draft.name }))) && remove(draft.id)}>
            <Icon name="delete" /><span>{t.profiles.delete}</span>
          </button>
        </div>
      </div>
      {builtin ? (
        <p className="sub">{t.profiles.passthroughNote}</p>
      ) : (
        <>
          <div className="profile__bar">
            <div className="tabs">
              {tabs.map((item) => (
                <button key={item} className={tab === item ? 'on' : undefined} onClick={() => setTab(item)}>{t.tabs[item]}</button>
              ))}
            </div>
            <span className="sub profile__unsaved">{dirty ? t.editor.unsaved : ''}</span>
            <button onClick={revert} disabled={!dirty}>{t.editor.revert}</button>
            <button className="primary" onClick={() => save()} disabled={!dirty}>{t.editor.save}</button>
          </div>
          <div className="profile__tab">
            {tab === 'buttons' && (
              <>
                <div className="box card pad__box"><ControllerImage /></div>
                <ButtonsTab />
              </>
            )}
            {tab === 'analog' && <AnalogTab />}
            {tab === 'layers' && <LayersTab />}
            {tab === 'touch' && <TouchTab />}
            {tab === 'wheel' && <WheelTab />}
            {tab === 'overlay' && <OverlayTab />}
          </div>
        </>
      )}
    </section>
  );
}
