// SPDX-License-Identifier: GPL-3.0-only
import { Dialog } from '@/components/common/Dialog';
import { OutputPicker } from '@/components/OutputPicker';
import type { Output } from '@/api/types';
import { t } from '@/locales';
import { useAppStore } from '@/stores/appStore';
import { useDialogStore } from '@/stores/dialogStore';

export function DialogHost() {
  const dialog = useDialogStore((s) => s.dialog);
  const close = useDialogStore((s) => s.close);
  const catalog = useAppStore((s) => s.info?.outputs);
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

  const pick = (output: Output | undefined) => { close(); dialog.done(output); };
  return (
    <Dialog onClose={close} wide>
      <OutputPicker title={dialog.title} catalog={catalog!} current={dialog.current} allowOriginal={dialog.allowOriginal} pick={pick} cancel={close} />
    </Dialog>
  );
}
