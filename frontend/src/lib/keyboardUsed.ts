// SPDX-License-Identifier: GPL-3.0-only
// Whether the screen is used with a real keyboard. In the device's app the daemon tells: the controller arrives here as keys
// too. In a browser there is no controller to tell apart: a first key pressed says it.
import { create } from 'zustand';
import { useAppStore } from '@/stores/appStore';

const useTyped = create<{ typed: boolean }>(() => ({ typed: false }));

if (typeof window !== 'undefined' && !(window as { hix?: unknown }).hix) {
  window.addEventListener('keydown', (event) => { if (event.isTrusted) useTyped.setState({ typed: true }); }, true);
}

export function useKeyboard(): boolean {
  const told = useAppStore((s) => !!s.daemon?.keyboard);
  const typed = useTyped((s) => s.typed);
  return (window as { hix?: unknown }).hix ? told : typed;
}
