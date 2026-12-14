// SPDX-License-Identifier: GPL-3.0-only
import { useEffect, useState } from 'react';
import type { Api } from './api/client';
import type { Bridge } from './api/http';
import { PASSTHROUGH_ID } from './api/types';
import { Notices } from './components/Notices';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { Leaving } from './components/Modal';
import { TabBar } from './components/TabBar';
import { DialogHost } from './dialogs/DialogHost';
import { LayersDrawer } from './drawers/LayersDrawer';
import { ProfilesDrawer } from './drawers/ProfilesDrawer';
import { SettingsDrawer } from './drawers/SettingsDrawer';
import { t } from './locales';
import { currentProfile, useAppStore } from './stores/appStore';
import { AnalogView } from './views/AnalogView';
import { ButtonsView } from './views/ButtonsView';
import { OverlayView } from './views/OverlayView';
import { TouchView } from './views/TouchView';

export default function App({ api, win, desktop }: { api: Api; win?: Bridge['win']; desktop?: Bridge['desktop'] }) {
  const ready = useAppStore((s) => !!s.info && s.profiles.length > 0);
  const builtin = useAppStore((s) => currentProfile(s)?.id === PASSTHROUGH_ID);
  const tab = useAppStore((s) => s.tab);
  const unmapped = useAppStore((s) => !!s.daemon?.app_on_screen);
  // the web screen is locked while the device's own app is in use, so that the two cannot overwrite each other: in game mode
  // while it is what the screen shows, in desktop mode while its window is up
  const locked = useAppStore((s) => !win && !!s.daemon && (s.daemon.game_mode ? s.daemon.app_on_screen : s.daemon.app_open));
  const drawer = useAppStore((s) => s.drawer);
  // a closed side panel stays until it has slid out, whatever closed it
  const [panel, setPanel] = useState(drawer);
  if (drawer && drawer !== panel) setPanel(drawer);
  const shown = useAppStore((s) => currentProfile(s)?.id);
  useEffect(() => {
    void useAppStore.getState().start(api);
    // the daemon says when something changed (the plugin switches the profile, say) or when it is gone
    return api.subscribe((state) => useAppStore.getState().received(state), (line) => useAppStore.setState({ line }));
  }, [api]);
  useEffect(() => {
    const { notify, dismiss } = useAppStore.getState();
    if (builtin) notify(t.profiles.passthroughNote, { key: 'passthrough' });
    else dismiss('passthrough');
  }, [builtin]);
  useEffect(() => {
    const { notify, dismiss } = useAppStore.getState();
    if (win && unmapped) notify(t.app.unmapped, { key: 'unmapped' });
    else dismiss('unmapped');
  }, [win, unmapped]);
  if (locked) return <p className="empty">{t.app.locked}</p>;
  return (
    <>
      <Header win={win} />
      {ready && <TabBar />}
      <main id="main" key={shown}>
        {!ready && <p className="empty">{t.app.loading}</p>}
        {/* the built-in profile is shown like any other; its controls are off */}
        <fieldset className="readonly" disabled={builtin}>
          {ready && tab === 'buttons' && <ButtonsView />}
          {ready && (tab === 'sticks' || tab === 'triggers') && <AnalogView kind={tab} />}
          {ready && tab === 'touch' && <TouchView />}
          {ready && tab === 'overlay' && <OverlayView />}
          {/* 'gyro' and 'extensions': nothing is there yet */}
        </fieldset>
      </main>
      <Footer />
      <Notices />
      <Leaving.Provider value={panel && !drawer ? () => setPanel(null) : null}>
        {ready && panel === 'profiles' && <ProfilesDrawer local={!!win} />}
        {ready && panel === 'layers' && <LayersDrawer />}
        {ready && panel === 'settings' && <SettingsDrawer desktop={desktop} />}
      </Leaving.Provider>
      <DialogHost />
    </>
  );
}
