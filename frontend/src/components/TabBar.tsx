// SPDX-License-Identifier: GPL-3.0-only
// The views, between the signs of the two bumpers that step through them.
import { useEffect } from 'react';
import { releaseActive } from '@/lib/active';
import { onBumper } from '@/lib/bumpers';
import { t } from '@/locales';
import { useAppStore, type Tab } from '@/stores/appStore';
import { Icon } from './Icon';

export function TabBar() {
  const tab = useAppStore((s) => s.tab);
  const touch = useAppStore((s) => !!s.info?.device.has_touch);
  const { setTab } = useAppStore.getState();
  const tabs: Tab[] = ['buttons', 'triggers', 'sticks', ...(touch ? (['touch', 'overlay'] as const) : [])];

  // LB and RB: the tab before and after, around the ends
  useEffect(() => onBumper((step) => {
    if (document.querySelector('dialog[open]')) return;
    releaseActive();
    setTab(tabs[(tabs.indexOf(useAppStore.getState().tab) + step + tabs.length) % tabs.length]);
  }));
  return (
    <div className="tabbar">
      <Icon name="lb" className="tabbar__bumper tabbar__bumper--left" />
      <nav className="tabbar__tabs">
        {tabs.map((item) => (
          <button key={item} className={tab === item ? 'tabbar__tab is-on' : 'tabbar__tab'} aria-current={tab === item} onClick={() => setTab(item)}>{t.tabs[item]}</button>
        ))}
      </nav>
      <Icon name="rb" className="tabbar__bumper tabbar__bumper--right" />
    </div>
  );
}
