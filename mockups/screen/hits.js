// SPDX-License-Identifier: GPL-3.0-only
// A small input is touched by a larger area over it (.hit, data-hit): what the pointer does there shows on the input itself.
import { $, $$ } from './dom.js';

const inputOf = (hit) => $(`[data-part="${hit.dataset.hit}"]`, hit.closest('.face'));

export function bindHits() {
  for (const hit of $$('.hit')) {
    const set = (name, on) => inputOf(hit).classList.toggle(name, on);
    hit.addEventListener('pointerenter', () => set('is-hover', true));
    hit.addEventListener('pointerleave', () => { set('is-hover', false); set('is-pressed', false); });
    hit.addEventListener('pointerdown', () => set('is-pressed', true));
    hit.addEventListener('pointerup', () => set('is-pressed', false));
    hit.addEventListener('pointercancel', () => set('is-pressed', false));
  }
}
