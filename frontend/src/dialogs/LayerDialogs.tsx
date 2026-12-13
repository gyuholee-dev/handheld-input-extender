// SPDX-License-Identifier: GPL-3.0-only
// A layer's settings: name, the button that holds it, removing it.
import { Icon } from '@/components/Icon';
import { Modal } from '@/components/Modal';
import { INPUTS } from '@/lib/inputs';
import { holders } from '@/lib/layers';
import { fill, t } from '@/locales';
import { currentProfile, useAppStore } from '@/stores/appStore';
import { confirm } from '@/stores/dialogStore';

export function LayerDialog({ id, close }: { id: string; close: () => void }) {
  const profile = useAppStore((s) => currentProfile(s)!);
  const device = useAppStore((s) => s.info!.device);
  const { edit, setLayer } = useAppStore.getState();
  const layer = profile.layers.find((l) => l.id === id);
  if (!layer) return null;
  const change = (patch: { name?: string; hold?: string }) => edit((d) => { Object.assign(d.layers.find((l) => l.id === id)!, patch); });
  const rename = (name: string) => { if (name.trim()) change({ name: name.trim() }); };
  const remove = async () => {
    if (!(await confirm(fill(t.layers.deleteConfirm, { name: layer.name }), t.dialog.delete))) return;
    close();
    setLayer(null);
    edit((d) => { d.layers = d.layers.filter((l) => l.id !== id); });
  };
  return (
    <Modal title={layer.name} onClose={close}>
      <div className="row">
        <span className="row__label">{t.layers.name}</span>
        <input aria-label={t.layers.name} maxLength={20} defaultValue={layer.name} onBlur={(e) => rename(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && rename(e.currentTarget.value)} />
      </div>
      <p className="picker__heading">{t.layers.hold}</p>
      <p className="note">{t.layers.note}</p>
      <div className="picker__grid">
        {holders(profile, device.buttons, layer.hold).map((button) => (
          <button key={button.source} className={layer.hold === button.source ? 'is-on' : undefined} aria-pressed={layer.hold === button.source} onClick={() => change({ hold: button.source })}>
            <Icon name={INPUTS[button.source]?.icon ?? ''} /><span>{INPUTS[button.source]?.label ?? button.label}</span>
          </button>
        ))}
      </div>
      <div className="dialog__buttons">
        <button onClick={remove}><Icon name="trash" /><span>{t.layers.delete}</span></button>
        <button className="is-primary" onClick={close}>{t.dialog.ok}</button>
      </div>
    </Modal>
  );
}
