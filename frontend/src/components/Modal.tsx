// SPDX-License-Identifier: GPL-3.0-only
// A modal <dialog>: Escape (B on the controller) and a click beside it close it. `side` makes it a panel at an edge.
import { useEffect, useRef, type ReactNode } from 'react';
import { t } from '@/locales';
import { Icon } from './Icon';

interface Props { title?: ReactNode; side?: 'left' | 'right'; onClose: () => void; children: ReactNode }

export function Modal({ title, side, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const before = document.activeElement as HTMLElement | null;
    if (!dialog.open) dialog.showModal();
    // the arrows start from the choice that is made, else from the first thing of the content
    const body = dialog.querySelector('.modal__body')!;
    (body.querySelector<HTMLElement>('.is-on') ?? body.querySelector<HTMLElement>('button:not(:disabled), input:not([type=file])'))?.focus();
    return () => {
      dialog.close();
      // the dialog is already out of the page here, so the browser does not give the focus back by itself
      if (before?.isConnected) before.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref} className={side ? `modal modal--side modal--${side}` : 'modal'}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="modal__box">
        {title !== undefined && (
          <div className="modal__head">
            <h2 className="modal__title">{title}</h2>
            <button className="iconbutton" aria-label={t.dialog.close} onClick={onClose}><Icon name="window-close" /></button>
          </div>
        )}
        <div className="modal__body">{children}</div>
      </div>
    </dialog>
  );
}
