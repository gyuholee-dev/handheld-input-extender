// SPDX-License-Identifier: GPL-3.0-only
// The layers of the profile on screen. Choosing one shows its mappings; the panel stays open until the user closes it.
import { Icon } from '@/components/Icon';
import { Modal } from '@/components/Modal';
import { addLayer } from '@/lib/layers';
import { t } from '@/locales';
import { currentProfile, useAppStore } from '@/stores/appStore';
import { openDialog } from '@/stores/dialogStore';

export function LayersDrawer() {
  const profile = useAppStore((s) => currentProfile(s)!);
  const current = useAppStore((s) => s.layer);
  const { setLayer, setDrawer } = useAppStore.getState();
  return (
    <Modal side="right" title={t.layers.title} onClose={() => setDrawer(null)}>
      <div className="menu">
        <button className={!profile.layers.some((l) => l.id === current) ? 'menu__item is-on' : 'menu__item'} onClick={() => setLayer(null)}>{t.layers.base}</button>
        {profile.layers.map((layer) => (
          <div className="menu__row" key={layer.id}>
            <button className={current === layer.id ? 'menu__item is-on' : 'menu__item'} onClick={() => setLayer(layer.id)}>{layer.name}</button>
            <button className="iconbutton" aria-label={t.layers.edit} onClick={() => openDialog({ kind: 'layer', id: layer.id })}><Icon name="edit" /></button>
          </div>
        ))}
        <button className="menu__item" onClick={addLayer}><Icon name="plus" /><span>{t.layers.add}</span></button>
      </div>
    </Modal>
  );
}
