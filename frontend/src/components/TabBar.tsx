// SPDX-License-Identifier: GPL-3.0-only
// The views, and for the views that have mappings the layer on screen.
import { useEffect } from 'react';
import { PASSTHROUGH_ID } from '@/api/types';
import { releaseActive } from '@/lib/active';
import { onBumper } from '@/lib/bumpers';
import { addLayer } from '@/lib/layers';
import { t } from '@/locales';
import { currentProfile, useAppStore, type Tab } from '@/stores/appStore';
import { openDialog } from '@/stores/dialogStore';
import { Icon } from './Icon';

export function TabBar() {
  const tab = useAppStore((s) => s.tab);
  const layer = useAppStore((s) => s.layer);
  const profile = useAppStore(currentProfile);
  const touch = useAppStore((s) => !!s.info?.device.has_touch);
  const { setTab, setLayer } = useAppStore.getState();
  const tabs: Tab[] = ['buttons', 'triggers', 'sticks', ...(touch ? (['touch', 'overlay'] as const) : [])];
  const layered = (tab === 'buttons' || tab === 'sticks' || tab === 'triggers') && profile && profile.id !== PASSTHROUGH_ID;
  const current = profile?.layers.find((item) => item.id === layer);

  // LB and RB: the tab before and after, around the ends
  useEffect(() => onBumper((step) => {
    if (document.querySelector('dialog[open]')) return;
    releaseActive();
    setTab(tabs[(tabs.indexOf(useAppStore.getState().tab) + step + tabs.length) % tabs.length]);
  }));
  return (
    <div className="tabbar">
      <nav className="tabbar__tabs">
        {tabs.map((item) => (
          <button key={item} className={tab === item ? 'tabbar__tab is-on' : 'tabbar__tab'} aria-current={tab === item} onClick={() => setTab(item)}>{t.tabs[item]}</button>
        ))}
      </nav>
      {layered && (
        <div className="layerbar">
          <span className="layerbar__label">{t.layers.title}</span>
          <div className="layerbar__list">
            <button className={!current ? 'layerbar__item is-on' : 'layerbar__item'} onClick={() => setLayer(null)}>{t.layers.base}</button>
            {profile.layers.map((item) => (
              <button
                key={item.id} className={current?.id === item.id ? 'layerbar__item is-on' : 'layerbar__item'}
                onClick={() => (current?.id === item.id ? openDialog({ kind: 'layer', id: item.id }) : setLayer(item.id))}
              >
                {item.name}{current?.id === item.id && <Icon name="edit" label={t.layers.edit} />}
              </button>
            ))}
          </div>
          <button className="layerbar__current" aria-label={t.layers.title} onClick={() => openDialog({ kind: 'layers' })}>
            <span>{current?.name ?? t.layers.base}</span><Icon name="chevron-down" />
          </button>
          <button className="layerbar__add" aria-label={t.layers.add} onClick={addLayer}><Icon name="plus" /></button>
        </div>
      )}
    </div>
  );
}
