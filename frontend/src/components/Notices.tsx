// SPDX-License-Identifier: GPL-3.0-only
// What the user has to know comes up out of the footer. It goes down again by itself; what is wrong stays until it is closed.
// One is shown at a time: the newest, and under it the errors that are still open.
import { t } from '@/locales';
import { useAppStore } from '@/stores/appStore';
import { Icon } from './Icon';

// in the top layer, so that a panel or a popup that is open does not lie over it
const raise = (element: HTMLElement | null) => { if (element && !element.matches(':popover-open')) element.showPopover(); };

export function Notices() {
  const notice = useAppStore((s) => s.notices.at(-1));
  const dismiss = useAppStore((s) => s.dismiss);
  if (!notice) return null;
  const { id, text, error, sticky } = notice;
  return (
    <div className="notices" popover="manual" ref={raise} key={id}>
      <div
        className={`notice${error ? ' notice--error' : ''}${sticky ? '' : ' notice--passing'}`} role={error ? 'alert' : 'status'}
        // the end of the going down: how long it stays is the style sheet's
        onAnimationEnd={(e) => e.animationName === 'notice-out' && dismiss(id)}
      >
        <span>{text}</span>
        {sticky && <button className="iconbutton" aria-label={t.dialog.close} onClick={() => dismiss(id)}><Icon name="window-close" /></button>}
      </div>
    </div>
  );
}
