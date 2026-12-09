// SPDX-License-Identifier: GPL-3.0-only
import { Dialog } from '@/components/common/Dialog';
import { OutputListEditor } from '@/components/OutputListEditor';
import type { Output } from '@/api/types';
import { t } from '@/locales';
import { useAppStore } from '@/stores/appStore';
import { useDialogStore } from '@/stores/dialogStore';

export function DialogHost() {
  const dialog = useDialogStore((s) => s.dialog);
  const close = useDialogStore((s) => s.close);
  const info = useAppStore((s) => s.info);
  if (!dialog) return null;

  if (dialog.kind === 'confirm') {
    const answer = (ok: boolean) => { close(); dialog.done(ok); };
    return (
      <Dialog onClose={() => answer(false)}>
        <p className="dialog__text">{dialog.text}</p>
        <div className="dialog__buttons">
          <button onClick={() => answer(false)}>{t.dialog.cancel}</button>
          <button className="primary" onClick={() => answer(true)}>{t.dialog.ok}</button>
        </div>
      </Dialog>
    );
  }

  if (dialog.kind === 'info') {
    return (
      <Dialog onClose={close}>
        <span className="ti">{t.info.title}</span>
        <p className="dialog__text">{t.info.tested}</p>
        <p className="dialog__text">{t.info.requires}</p>
        {info?.web_address && (
          <p className="dialog__text">
            <span className="ti">{t.info.web}</span> <span className="val selectable">{info.web_address}</span>
            <br /><span className="sub">{t.info.webNote}</span>
          </p>
        )}
        <p className="sub">{t.info.version} {info?.version} · {t.info.license} GPL-3.0-only · {t.info.device} {info?.device.name}</p>
        <div className="dialog__buttons"><button onClick={close}>{t.dialog.close}</button></div>
      </Dialog>
    );
  }

  const done = (outputs: Output[] | undefined) => { close(); dialog.done(outputs); };
  return (
    <Dialog onClose={close} wide>
      <OutputListEditor title={dialog.title} catalog={info!.outputs} current={dialog.current} allowOriginal={dialog.allowOriginal} add={dialog.add} done={done} cancel={close} />
    </Dialog>
  );
}
