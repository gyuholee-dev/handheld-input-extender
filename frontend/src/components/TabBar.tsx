// SPDX-License-Identifier: GPL-3.0-only
// The views, between the signs of the two bumpers that step through them.
import { useEffect, type CSSProperties } from 'react';
import { releaseActive } from '@/lib/active';
import { columnsInside } from '@/lib/boardLayout';
import { onBumper } from '@/lib/bumpers';
import { useWideLayout } from '@/lib/wideLayout';
import { t } from '@/locales';
import { useAppStore, type Tab } from '@/stores/appStore';
import { BumperSign } from './BumperSign';

export function TabBar() {
  const tab = useAppStore((s) => s.tab);
  const touch = useAppStore((s) => !!s.info?.device.has_touch);
  const { setTab } = useAppStore.getState();
  const wide = useWideLayout();
  const tabs: Tab[] = ['buttons', 'triggers', 'sticks', ...(touch ? (['touch', 'overlay'] as const) : [])];

  // LB and RB: the tab before and after, around the ends
  useEffect(() => onBumper((step) => {
    if (document.querySelector('dialog[open]')) return false;
    releaseActive();
    setTab(tabs[(tabs.indexOf(useAppStore.getState().tab) + step + tabs.length) % tabs.length]);
    return true;
  }));
  return (
    <div className="tabbar" style={wide ? { '--columns': `${columnsInside(wide.layout)}px` } as CSSProperties : undefined}>
      <BumperSign side="left" className="tabbar__bumper" />
      <nav className="tabbar__tabs">
        {tabs.map((item) => (
          <button key={item} className={tab === item ? 'tabbar__tab is-on' : 'tabbar__tab'} aria-current={tab === item} onClick={() => setTab(item)}>{t.tabs[item]}</button>
        ))}
      </nav>
      <BumperSign side="right" className="tabbar__bumper" />
    </div>
  );
}
