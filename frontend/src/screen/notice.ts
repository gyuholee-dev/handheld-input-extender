// SPDX-License-Identifier: GPL-3.0-only
// What the user is told: one at a time, in the order it came (the store keeps the line). An error stays until it is
// confirmed with its button; the rest goes by itself.
import { useAppStore } from '@/stores/appStore';
import { $ } from './dom';
import { noticeFocus } from './navigate';

const SHOWN_MS = 1600;       // what goes by itself

let shown = 0;
let timer = 0;

export function notice(): void {
  const [next] = useAppStore.getState().notices;
  if ((next?.id ?? 0) === shown) return;
  shown = next?.id ?? 0;
  clearTimeout(timer);
  const confirm = $('.toast__confirm');
  confirm.hidden = !next?.sticky;
  $('.toast').classList.toggle('is-shown', !!next);
  $('.toast').classList.toggle('is-error', !!next?.sticky);
  if (next) $('.toast__text').textContent = next.text;
  noticeFocus(next?.sticky ? confirm : null);
  if (next && !next.sticky) timer = window.setTimeout(() => useAppStore.getState().dismiss(next.id), SHOWN_MS);
}

export function bindNotice(): void {
  $('.toast__confirm').addEventListener('click', () => useAppStore.getState().dismiss(shown));
}
