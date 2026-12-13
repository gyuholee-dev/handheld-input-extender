// SPDX-License-Identifier: GPL-3.0-only
// The title bar: the profile on screen, the device, the layer on screen (for the views that have mappings), help, the settings and
// (in the desktop app) the window buttons.
import { PASSTHROUGH_ID } from '@/api/types';
import type { Bridge } from '@/api/http';
import { t } from '@/locales';
import { currentProfile, useAppStore } from '@/stores/appStore';
import { openDialog } from '@/stores/dialogStore';
import { Icon } from './Icon';

export function Header({ win }: { win?: Bridge['win'] }) {
  const profile = useAppStore(currentProfile);
  const active = useAppStore((s) => s.daemon?.active_profile);
  const device = useAppStore((s) => s.info?.device.name);
  const setDrawer = useAppStore((s) => s.setDrawer);
  const tab = useAppStore((s) => s.tab);
  const layer = useAppStore((s) => s.layer);
  const layered = (tab === 'buttons' || tab === 'sticks' || tab === 'triggers') && profile && profile.id !== PASSTHROUGH_ID;
  const current = profile?.layers.find((item) => item.id === layer);
  return (
    <header id="header">
      <span className="header__logo"><Icon name="app-title" label={t.app.title} /></span>
      <button className="header__profile" disabled={!profile} onClick={() => setDrawer('profiles')}>
        <span className="header__name">{profile?.name ?? t.app.loading}</span>
        {profile && profile.id === active && <span className="mark mark--use header__inuse">{t.profiles.inUse}</span>}
      </button>
      {device && <span className="header__device">{device}</span>}
      <span className="header__tools">
        {layered && (
          <button className="header__layer" aria-label={`${t.layers.title}: ${current?.name ?? t.layers.base}`} onClick={() => setDrawer('layers')}>
            <span className="header__name">{current?.name ?? t.layers.base}</span>
          </button>
        )}
        <button className="header__help" aria-label={t.help.title} onClick={() => openDialog({ kind: 'help' })}>
          <Icon name="help" />
        </button>
        <button className="header__settings" aria-label={t.settings.title} onClick={() => setDrawer('settings')}>
          <Icon name="settings" />
        </button>
      </span>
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
