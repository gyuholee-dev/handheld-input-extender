// SPDX-License-Identifier: GPL-3.0-only
// How the touch regions of this profile are shown over the game.
import { useEffect, useRef } from 'react';
import { Icon } from '@/components/Icon';
import { Slider } from '@/components/Slider';
import { regionLabel } from '@/lib/outputs';
import { emptyBody } from '@/lib/profiles';
import { t } from '@/locales';
import { currentProfile, useAppStore } from '@/stores/appStore';
import { regionBox } from './regionBox';

const COLORS = ['#5c8df6', '#ffffff', '#4cd07d', '#ffb340', '#ff5d6c', '#b57cff'];

export function OverlayView() {
  const profile = useAppStore((s) => currentProfile(s)!);
  const catalog = useAppStore((s) => s.info!.outputs);
  const { edit, setDrawer } = useAppStore.getState();
  const look = profile.overlay;
  const input = useRef<HTMLInputElement>(null);
  const background = `color-mix(in srgb, ${look.color} ${Math.round(look.opacity * 100)}%, transparent)`;
  const drawn = profile.regions.filter((r) => r.type !== 'page'); // a page region is not drawn over the game

  // saved when the colour is settled, not at every colour the picker passes
  useEffect(() => {
    const element = input.current!;
    const settled = () => edit((d) => { d.overlay.color = element.value; });
    element.addEventListener('change', settled);
    return () => element.removeEventListener('change', settled);
  }, [edit]);

  return (
    <div className="page overlay">
      <section className="card overlay__form">
        <div className="row">
          <span className="row__label">{t.overlay.color}</span>
          <span className="row__control overlay__colors">
            {COLORS.map((color) => (
              <button key={color} className={look.color === color ? 'overlay__color is-on' : 'overlay__color'} aria-label={color} style={{ background: color }} onClick={() => edit((d) => { d.overlay.color = color; })} />
            ))}
            <input ref={input} className="overlay__custom" type="color" aria-label={t.overlay.color} key={look.color} defaultValue={look.color} />
          </span>
        </div>
        <div className="row">
          <span className="row__label">{t.overlay.opacity}</span>
          <span className="row__control">
            <Slider label={t.overlay.opacity} value={Math.round(look.opacity * 100)} min={5} max={100} step={5} show={(v) => `${v}%`} commit={(v) => edit((d) => { d.overlay.opacity = v / 100; })} />
          </span>
        </div>
        <label className="row">
          <span className="row__label">{t.overlay.labels}</span>
          <input type="checkbox" className="switch" checked={look.labels} onChange={(e) => edit((d) => { d.overlay.labels = e.target.checked; })} />
        </label>
        <div className="dialog__buttons">
          <button onClick={() => edit((d) => { d.overlay = emptyBody(d.name).overlay; })}><Icon name="restore" /><span>{t.defaults.button}</span></button>
        </div>
        <p className="note">{t.overlay.global}</p>
        <button onClick={() => setDrawer('settings')}><Icon name="settings" /><span>{t.settings.title}</span></button>
        <p className="note">{t.overlay.perf}</p>
      </section>
      <section className="overlay__preview">
        <h2 className="card__title">{t.overlay.preview}</h2>
        <div className="screen">
          {drawn.map((region) => (
            <div key={region.id} className={`region region--${region.type} region--shown`} style={{ ...regionBox(region), background, borderColor: look.color }}>
              {look.labels && <span className="region__label">{regionLabel(region, catalog)}</span>}
            </div>
          ))}
        </div>
        {!drawn.length && <p className="note">{t.overlay.empty}</p>}
      </section>
    </div>
  );
}
