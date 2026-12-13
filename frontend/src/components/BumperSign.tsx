// SPDX-License-Identifier: GPL-3.0-only
// At each end of a row of tabs, what steps through it: LB and RB, or, while a keyboard is used, the keys that do the same.
import { useKeyboard } from '@/lib/keyboardUsed';
import { Icon } from './Icon';

export function BumperSign({ side, className }: { side: 'left' | 'right'; className: string }) {
  const keyboard = useKeyboard();
  const at = `${className} ${className}--${side}`;
  if (!keyboard) return <Icon name={side === 'left' ? 'lb' : 'rb'} className={at} />;
  return <kbd className={`${at} bumperkey`}>{side === 'left' ? 'PgUp' : 'PgDn'}</kbd>;
}
