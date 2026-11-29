// SPDX-License-Identifier: GPL-3.0-only
import { shortLabel } from '@/lib/profiles';
import { t } from '@/locales';
import { useAppStore } from '@/stores/appStore';
import { percent } from './TouchTab';

export function OverlayTab() {
  const look = useAppStore((s) => s.draft!.overlay);
  const regions = useAppStore((s) => s.draft!.regions);
  const catalog = useAppStore((s) => s.info!.outputs);
  const edit = useAppStore((s) => s.edit);
  const fill = `color-mix(in srgb, ${look.color} ${Math.round(look.opacity * 100)}%, transparent)`;
  return (
    <div className="overlaytab">
      <div className="box card fgroup">
        <div className="fld">
          <span className="fld__label">{t.overlay.color}</span>
          <input type="color" value={look.color} onChange={(e) => edit((d) => { d.overlay.color = e.target.value; })} />
        </div>
        <div className="fld">
          <span className="fld__label">{t.overlay.opacity}</span>
          <div className="fld__group">
            <input
              type="range" min={5} max={100} step={5} value={Math.round(look.opacity * 100)}
              onChange={(e) => edit((d) => { d.overlay.opacity = Number(e.target.value) / 100; })}
            />
            <span className="val">{Math.round(look.opacity * 100)}%</span>
          </div>
        </div>
        <div className="fld">
          <span className="fld__label">{t.overlay.labels}</span>
          <input type="checkbox" className="sw" checked={look.labels} onChange={(e) => edit((d) => { d.overlay.labels = e.target.checked; })} />
        </div>
      </div>
      <span className="ti">{t.overlay.preview}</span>
      <div className="touch__screen touch__screen--preview">
        {regions.map((region) => (
          <div key={region.id} className="region region--preview" style={{ ...percent(region), background: fill, borderColor: look.color }}>
            {look.labels && <span className="region__label">{region.label ?? shortLabel(region.output, catalog)}</span>}
          </div>
        ))}
      </div>
      <p className="sub">{t.overlay.global}</p>
      <p className="sub">{t.overlay.perf}</p>
    </div>
  );
}
