// SPDX-License-Identifier: GPL-3.0-only
// Tells the desktop app when a text field has the focus: the controller then stays Steam's, whose on-screen keyboard is
// worked with it.
export const TYPING = 'textarea, input[type=text], input[type=number], input:not([type])';

export function trackTyping(): void {
  const tell = (window as { hix?: { typing?: (on: boolean) => void } }).hix?.typing;
  if (!tell) return;
  document.addEventListener('focusin', (event) => tell((event.target as Element).matches(TYPING)));
  document.addEventListener('focusout', () => tell(false));
}
