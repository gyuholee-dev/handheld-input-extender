// SPDX-License-Identifier: GPL-3.0-only
// The title bar: the profile on screen, the device, the settings and (in the desktop app) the window buttons.
import title from '@/assets/icons/app-title.svg';
import type { Bridge } from '@/api/http';
import { t } from '@/locales';
import { currentProfile, useAppStore } from '@/stores/appStore';
import { Icon } from './Icon';

export function Header({ win }: { win?: Bridge['win'] }) {
  const profile = useAppStore(currentProfile);
  const active = useAppStore((s) => s.daemon?.active_profile);
  const device = useAppStore((s) => s.info?.device.name);
  const setDrawer = useAppStore((s) => s.setDrawer);
  return (
    <header id="header">
      <span className="header__logo"><img src={title} alt={t.app.title} /></span>
      <button className="header__profile" disabled={!profile} onClick={() => setDrawer('profiles')}>
        <span className="header__name">{profile?.name ?? t.app.loading}</span>
        {profile && profile.id === active && <span className="header__inuse">{t.profiles.inUse}</span>}
        <Icon name="chevron-down" className="header__chevron" />
      </button>
      {device && <span className="header__device">{device}</span>}
      <button className="header__settings" aria-label={t.settings.title} onClick={() => setDrawer('settings')}>
        <Icon name="settings" /><span className="header__settingslabel">{t.settings.title}</span>
      </button>
      {win && (
        <span className="header__window">
          <button className="iconbutton" aria-label={t.window.minimize} onClick={win.minimize}><Icon name="window-minimize" /></button>
          <button className="iconbutton" aria-label={t.window.maximize} onClick={win.maximize}><Icon name="window-maximize" /></button>
          <button className="iconbutton" aria-label={t.window.close} onClick={win.close}><Icon name="window-close" /></button>
        </span>
      )}
    </header>
  );
}
