// SPDX-License-Identifier: GPL-3.0-only
// State to screen: the classes on .app say what is shown, the camera moves, the tags and the side menu are drawn.
import { useAppStore } from '@/stores/appStore';
import { isDPad, isRear, isStick, isTop } from './catalog';
import { camera, place } from './camera';
import { $, $$, app, part } from './dom';
import { drawPanel, drawSlots } from './panel';
import { state } from './state';
import { drawTags } from './tags';
import { RING } from './tag-layout';

const SLOTS_RADIUS = { stick: 23, dpad: 32 };   // the radius on the drawing of a stick's hole and of the d-pad's, which the slots stand round

/** what has a mapping is coloured; the hole of a stick is its four directions, the head is its click */
function markMapped(): void {
  const { mapped, directions } = state;
  const mark = (attribute: string, among: object) => $$<SVGElement>(`[data-${attribute}]`)
    .forEach((element) => element.classList.toggle('is-mapped', element.dataset[attribute]! in among));
  mark('part', mapped);
  mark('arm', mapped);
  mark('top', mapped);
  mark('ghost', mapped);
  mark('dir', directions);
}

export function render(): void {
  const { selected, view, listing, profile } = state;
  app.dataset.view = view;
  app.classList.toggle('profiles-open', state.menu);
  $$('.rail__side [data-profile]').forEach((row) => row.classList.toggle('is-current', Number(row.dataset.profile) === profile));
  app.classList.toggle('zoomed', !!selected);
  app.classList.toggle('with-slots', isStick(selected) || isDPad(selected));
  app.classList.toggle('rear', isRear(selected) || (!!selected && state.fromBack));
  app.classList.toggle('from-top', isTop(selected));
  app.classList.toggle('listing', listing);
  $('.mode').classList.toggle('is-current', state.pressing);
  $('.mode').setAttribute('aria-pressed', String(state.pressing));
  $('.mock__mode').classList.toggle('is-current', state.pressing);      // temporary (styles/_mockup.scss)
  $('.mock__mode').setAttribute('aria-pressed', String(state.pressing));
  $$('.rail [data-view]').forEach((button) => button.classList.toggle('is-current', button.dataset.view === view));
  const on = (attribute: string) => $$<SVGElement>(`[data-${attribute}]`)
    .forEach((element) => element.classList.toggle('is-on', element.dataset[attribute] === selected));
  ['part', 'arm', 'top', 'dir'].forEach(on);
  markMapped();
  drawTags();
  $('.corner__name').textContent = state.name;
  $('.mock__name').textContent = state.name;      // temporary (styles/_mockup.scss)
  $('.mock__device').textContent = useAppStore.getState().info?.device.name ?? '';

  const shot = camera();
  $('.camera').style.transform = `translate(${shot.x}px, ${shot.y}px) scale(${shot.scale})`;
  // temporary (styles/_mockup.scss): where the shape of the tags begins and ends on screen - the message areas reach to there
  if (view === 'buttons' && !selected) {
    const onScreen = (y: number) => `${$('.content').offsetTop + shot.y + y * shot.scale}px`;
    app.style.setProperty('--guide-top', onScreen(RING.top));
    app.style.setProperty('--guide-bottom', onScreen(RING.bottom));
  }
  if (view === 'touch' && !selected) place($('.touch__area'), part('Screen')!.getBBox(), shot);
  if (!selected) return;                 // the side menu and the slots leave as they are
  app.classList.toggle('menu-left', !!shot.menuLeft);
  $('.panel').classList.toggle('at-left', !!shot.menuLeft);
  drawPanel();
  if (!isStick(selected) && !isDPad(selected)) return;
  const slots = $('.slots');
  Object.assign(slots.style, { left: `${shot.atX}px`, top: `${shot.atY}px` });
  slots.style.setProperty('--radius', `${SLOTS_RADIUS[isDPad(selected) ? 'dpad' : 'stick'] * shot.scale}px`);
  drawSlots();
}
