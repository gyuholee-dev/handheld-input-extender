// SPDX-License-Identifier: GPL-3.0-only
// A small input is touched by a larger area over it (.hit, data-hit), and an input with a tag by the tag too: what the pointer does there
// shows on the input itself. Of a stick's hole and of the d-pad it shows on the one direction pointed at, and on that direction's tag.
import { $, $$ } from './dom';

const DIRECTED = ['DPad', 'LStick', 'RStick'];

/** which of the four ways from the middle of `input` a place on the screen is */
export function wayAt(x: number, y: number, input: Element): string {
  const box = input.getBoundingClientRect();
  const dx = x - (box.left + box.width / 2);
  const dy = y - (box.top + box.height / 2);
  if (Math.abs(dx) > Math.abs(dy)) return dx < 0 ? 'left' : 'right';
  return dy < 0 ? 'up' : 'down';
}

/** marks the direction of `input` that is pointed at, on the drawing and on its tag; none with no `way` */
export function point(input: SVGElement, way?: string) {
  const name = input.dataset.part ?? '';
  if (!DIRECTED.includes(name)) return;
  const face = input.closest('.face')!;
  const drawn = name === 'DPad' ? '[data-arm]' : `[data-dir^="${name[0]}:"]`;
  const wanted = way && (name === 'DPad' ? `DPad${way[0].toUpperCase()}${way.slice(1)}` : `${name[0]}:${way}`);
  face.querySelectorAll<SVGElement>(drawn).forEach((area) => area.classList.toggle('is-pointed', (area.dataset.arm ?? area.dataset.dir) === wanted));
  face.querySelectorAll<SVGElement>(`.tag[data-input="${name}"]`).forEach((tag) => tag.classList.toggle('is-pointed', tag.dataset.way === way));
}

/** what the pointer does over `area` shows on `input`; `way` says which direction it is at, else where the pointer is says it */
export function showOn(area: Element, input: () => SVGElement, way?: () => string | undefined) {
  const set = (name: string, on: boolean) => input().classList.toggle(name, on);
  const aim = (event: Event) => {
    const { clientX, clientY } = event as PointerEvent;
    point(input(), way ? way() : wayAt(clientX, clientY, input()));
  };
  area.addEventListener('pointerenter', (event) => { set('is-hover', true); aim(event); });
  area.addEventListener('pointermove', aim);
  area.addEventListener('pointerleave', () => { set('is-hover', false); set('is-pressed', false); point(input()); });
  area.addEventListener('pointerdown', (event) => { set('is-pressed', true); aim(event); });
  area.addEventListener('pointerup', () => set('is-pressed', false));
  area.addEventListener('pointercancel', () => { set('is-pressed', false); point(input()); });
}

export function bindHits() {
  for (const hit of $$<SVGElement>('.hit')) showOn(hit, () => $(`[data-part="${hit.dataset.hit}"]`, hit.closest('.face')!));
  for (const name of DIRECTED) for (const input of $$<SVGElement>(`[data-part="${name}"]`)) showOn(input, () => input);
}
