// SPDX-License-Identifier: GPL-3.0-only
// The sign of what to press: the controller button, or, while a keyboard is used, the key that does the same.
import { useKeyboard } from '@/lib/keyboardUsed';
import { Icon } from './Icon';

const KEYS: Record<string, React.ReactNode> = { A: <Icon name="enter" />, B: 'Esc', Y: <Icon name="space" /> };

export function FootKey({ button, pad }: { button: string; /** the controller's even while a keyboard is used */ pad?: boolean }) {
  const keyboard = useKeyboard();
  return <kbd>{keyboard && !pad ? KEYS[button] : button}</kbd>;
}
