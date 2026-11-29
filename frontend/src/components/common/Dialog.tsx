// SPDX-License-Identifier: GPL-3.0-only
import { useEffect, useRef, type ReactNode } from 'react';

/** A modal <dialog>: Escape and a click on the backdrop close it. */
export function Dialog({ children, onClose, wide }: { children: ReactNode; onClose: () => void; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    if (!dialog.open) dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={wide ? 'wide' : undefined}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="dialog__body">{children}</div>
    </dialog>
  );
}
