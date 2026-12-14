// SPDX-License-Identifier: GPL-3.0-only
// What holds for the whole app (what belongs to a profile is changed in the profile), the log and what the app is.
import { useEffect, useState } from 'react';
import type { Bridge, DesktopOptions } from '@/api/http';
import { Icon } from '@/components/Icon';
import { Modal } from '@/components/Modal';
import { Slider } from '@/components/Slider';
import { THEMES, useTheme } from '@/lib/theme';
import { fill, t } from '@/locales';
import { useAppStore } from '@/stores/appStore';

export function SettingsDrawer({ desktop }: { desktop?: Bridge['desktop'] }) {
  const settings = useAppStore((s) => s.settings!);
  const info = useAppStore((s) => s.info!);
  const panel = useAppStore((s) => s.daemon?.panel);
  const { api, setDrawer, updateSettings, notify } = useAppStore.getState();
  const { theme, setTheme } = useTheme();
  const [options, setOptions] = useState<DesktopOptions | null>(null);
  useEffect(() => { void desktop?.options().then(setOptions); }, [desktop]);
  const [exporting, setExporting] = useState(false);
  const { overlay, haptics, touch_panel: touchPanel, app_control: control } = settings;

  const choice = <T extends string>(values: T[], value: T, label: (v: T) => string, pick: (v: T) => void) => (
    <span className="choice">
      {values.map((v) => <button key={v} className={v === value ? 'is-on' : undefined} onClick={() => pick(v)}>{label(v)}</button>)}
    </span>
  );
  const toggle = (label: string, checked: boolean, change: (checked: boolean) => void) => (
    <div className="row">
      <span className="row__label">{label}</span>
      <input type="checkbox" className="switch" aria-label={label} checked={checked} onChange={(e) => change(e.target.checked)} />
    </div>
  );

  const speed = (label: string, value: number, commit: (value: number) => void) => (
    <div className="row">
      <span className="row__label">{label}</span>
      <span className="row__control">
        <Slider label={label} value={value} min={50} max={200} step={10} show={(v) => `${v}%`} commit={commit} />
      </span>
    </div>
  );

  const choose = (patch: Partial<DesktopOptions>) => {
    void desktop!.set(patch).then(setOptions, (error: unknown) => notify(error instanceof Error ? error.message : String(error), { error: true }));
  };

  const exportLog = async () => {
    setExporting(true);
    try {
      notify(fill(t.settings.exported, { path: await api!.exportLog() }));
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), { error: true });
    }
    setExporting(false);
  };

  return (
    <Modal side="right" title={t.settings.title} onClose={() => setDrawer(null)}>
      <section className="settings">
        <h3>{t.settings.screen}</h3>
        <div className="row">
          <span className="row__label">{t.settings.theme}</span>
          {choice([...THEMES], theme, (v) => t.settings.themes[v], setTheme)}
        </div>
      </section>
      {options && (
        <section className="settings">
          <h3>{t.settings.app}</h3>
          {toggle(t.settings.autostart, options.autostart, (autostart) => choose({ autostart }))}
          {toggle(t.settings.tray, options.tray, (tray) => choose({ tray }))}
        </section>
      )}
      <section className="settings">
        <h3>{t.settings.control}</h3>
        {speed(t.settings.pointerSpeed, control.pointer_speed, (pointer_speed) => void updateSettings({ app_control: { pointer_speed } }))}
        {speed(t.settings.scrollSpeed, control.scroll_speed, (scroll_speed) => void updateSettings({ app_control: { scroll_speed } }))}
        {toggle(t.settings.swapSticks, control.swap_sticks, (swap_sticks) => void updateSettings({ app_control: { swap_sticks } }))}
      </section>
      {info.device.has_touch && (
        <>
          <section className="settings">
            <h3>{t.settings.overlay}</h3>
            {toggle(t.settings.show, overlay.enabled, (enabled) => void updateSettings({ overlay: { enabled } }))}
            <div className="row">
              <span className="row__label">{t.settings.mode}</span>
              {choice(['always', 'touch'], overlay.mode, (m) => (m === 'always' ? t.settings.always : t.settings.onTouch), (mode) => void updateSettings({ overlay: { mode } }))}
            </div>
            {overlay.mode === 'touch' && (
              <div className="row">
                <span className="row__label">{t.settings.hideDelay}</span>
                <span className="row__control">
                  <Slider label={t.settings.hideDelay} value={overlay.hide_delay_ms} min={0} max={3000} step={100} show={(v) => `${(v / 1000).toFixed(1)}s`}
                    commit={(hide_delay_ms) => void updateSettings({ overlay: { hide_delay_ms } })} />
                </span>
              </div>
            )}
          </section>
          {info.device.has_haptics && (
            <section className="settings">
              <h3>{t.settings.haptics}</h3>
              {toggle(t.settings.hapticsOn, haptics.enabled, (enabled) => void updateSettings({ haptics: { enabled } }))}
              <div className="row">
                <span className="row__label">{t.settings.strength}</span>
                {choice(['low', 'mid', 'high'], haptics.strength, (s) => t.settings[s], (strength) => void updateSettings({ haptics: { strength } }))}
              </div>
            </section>
          )}
          <section className="settings">
            <h3>{t.settings.panel}</h3>
            {toggle(t.settings.show, touchPanel.enabled, (enabled) => void updateSettings({ touch_panel: { enabled } }))}
            <p className="note">{t.settings.panelNote}</p>
            {panel === 'waiting' && <p className="note">{t.settings.panelWaiting}</p>}
          </section>
        </>
      )}
      <section className="settings">
        <h3>{t.settings.log}</h3>
        <button disabled={exporting} onClick={() => void exportLog()}><Icon name="download" /><span>{t.settings.exportLog}</span></button>
        <p className="note">{t.settings.exportNote}</p>
      </section>
      {info.web_address && (
        <section className="settings">
          <h3>{t.settings.web}</h3>
          <p className="settings__address">{info.web_address}</p>
          <p className="note">{t.settings.webNote}</p>
        </section>
      )}
      <section className="settings">
        <h3>{t.settings.about}</h3>
        <p className="note">{t.settings.tested}</p>
        <p className="note">{t.settings.requires}</p>
        <p className="note">{t.settings.version} {info.version} · {t.settings.license} GPL-3.0-only</p>
        <p className="note">{t.settings.device} {info.device.name}</p>
      </section>
    </Modal>
  );
}
