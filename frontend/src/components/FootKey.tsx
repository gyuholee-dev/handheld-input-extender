// SPDX-License-Identifier: GPL-3.0-only
// The sign of what to press: the controller button, or, while a keyboard is used, the key that does the same.
import { useKeyboard } from '@/lib/keyboardUsed';
import { Icon } from './Icon';

const KEYS: Record<string, React.ReactNode> = { A: <Icon name="enter" />, B: 'Esc', Y: <Icon name="space" /> };

export function FootKey({ button, keyboard }: { button: string; /** which sign, whatever is used now */ keyboard?: boolean }) {
  const used = useKeyboard();
  return <kbd>{(keyboard ?? used) ? KEYS[button] : button}</kbd>;
}
