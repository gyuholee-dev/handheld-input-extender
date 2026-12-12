// SPDX-License-Identifier: GPL-3.0-only
// A modal <dialog>: Escape (B on the controller) and a click beside it close it. `side` makes it a panel at an edge,
// which slides in and out.
import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react';
import { t } from '@/locales';
import { Icon } from './Icon';

/** Given to a side panel that was closed: it slides out and then calls this. */
export const Leaving = createContext<(() => void) | null>(null);

interface Props { title?: ReactNode; side?: 'left' | 'right'; onClose: () => void; children: ReactNode }

export function Modal({ title, side, onClose, children }: Props) {
  const ref = useRef<HTMLDialogElement>(null);
  const leaving = useContext(Leaving);
  const gone = side ? leaving : null; // a popup opened from a panel is not the panel
  useEffect(() => {
    const dialog = ref.current!;
    const before = document.activeElement as HTMLElement | null;
    // the control that opened it (where the browser gives no focus for a click, the one that was clicked last) shows it while it is open
    const opener = before?.matches('button') ? before : [...document.querySelectorAll<HTMLElement>('button[data-active]')].at(-1);
    // not in the header: there the panel slides over it, and a mark changing colour beside that stands out
    if (opener && !opener.closest('header')) opener.setAttribute('data-opened', '');
    if (!dialog.open) dialog.showModal();
    // the arrows start from the choice that is made, else from the first thing of the content
    const body = dialog.querySelector('.modal__body')!;
    (body.querySelector<HTMLElement>('.is-on') ?? body.querySelector<HTMLElement>('button:not(:disabled), input:not([type=file])'))?.focus();
    return () => {
      dialog.close();
      // the popup is gone at once, so the mark goes at once too, not fading out in plain sight
      if (opener?.hasAttribute('data-opened')) {
        opener.style.transition = 'none';
        opener.removeAttribute('data-opened');
        void opener.offsetWidth; // the style is settled with no fading before the fading is back
        opener.style.transition = '';
      }
      // the dialog is already out of the page here, so the browser does not give the focus back by itself
      if (before?.isConnected) before.focus();
    };
  }, []);
  return (
    <dialog
      ref={ref} className={side ? `modal modal--side modal--${side}${gone ? ' is-leaving' : ''}` : 'modal'}
      // the end of its own sliding, not of the backdrop's fading or of something inside
      onAnimationEnd={(e) => e.target === e.currentTarget && !e.nativeEvent.pseudoElement && gone?.()}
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
