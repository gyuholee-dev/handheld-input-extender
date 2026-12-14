// SPDX-License-Identifier: GPL-3.0-only
// At each end of a row of tabs, what steps through it: LB and RB, or, while a keyboard is used, the keys that do the same.
import { useKeyboard } from '@/lib/keyboardUsed';
import { Icon } from './Icon';

// It can be clicked as well, like the tab it leads to. The arrows do not reach it (the bumpers are for that), and it does
// not take the focus.
export function BumperSign({ side, className, press }: { side: 'left' | 'right'; className: string; press: () => void }) {
  const keyboard = useKeyboard();
  return (
    <button type="button" className={`bumper ${className} ${className}--${side}`} aria-label={side === 'left' ? 'LB' : 'RB'} tabIndex={-1} onPointerDown={(e) => e.preventDefault()} onClick={press}>
      {keyboard ? <kbd className="bumperkey">{side === 'left' ? '⇧Tab' : 'Tab'}</kbd> : <Icon name={side === 'left' ? 'lb' : 'rb'} />}
    </button>
  );
}
