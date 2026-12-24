// SPDX-License-Identifier: GPL-3.0-only
// State to screen: the classes on .app say what is shown, the camera moves, the tags and the side menu are drawn.
import { useAppStore } from '@/stores/appStore';
import { inputAt, isRear, isTop, slotsOf, stickOf } from './catalog';
import { camera, place, zoomedBox } from './camera';
import { $, $$, app, part, setIcon } from './dom';
import { drawPanel, drawSlots } from './panel';
import { state, TURNS, type Face, type Side } from './state';
import { drawTags } from './tags';
import { RING, TOP_RING } from './tag-layout';

// the radius on the drawing that the slots stand round: of a stick's hole, and of the ring of the d-pad or of A B X Y (two
// buttons are stood round by half of what they take)
const SLOTS_RADIUS = { stick: 23, four: 32 };

function showState(name: string, icon: string, label: string): void {
  const button = $(`.frame__state[data-state="${name}"]`);
  button.setAttribute('aria-label', label);
  const mark = button.querySelector<HTMLElement>('i')!;
  if (mark.dataset.icon === icon) return;
  mark.dataset.icon = icon;
  setIcon(mark, icon);
}

/** the device's name and the states at the top: what the screen is worked with, web access */
export function drawStates(): void {
  const { info, daemon } = useAppStore.getState();
  $('.frame__device').textContent = info?.device.name ?? '';
  const input = daemon?.keyboard ? ['keyboard', '키보드'] : state.touched ? ['touch', '터치'] : ['dpad', '컨트롤러'];
  showState('input', `input-${input[0]}-line`, `입력 방식: ${input[1]}`);
  const web = !!info?.web_address;
  showState('web', web ? 'web-on-line' : 'web-off-line', `웹 접속: ${web ? '켜짐' : '꺼짐'}`);
}

/** the inputs that stand with the zoomed one, itself among them; none while nothing is zoomed into */
function nearSelected(): string[] | null {
  const { selected } = state;
  return selected ? Object.values(slotsOf(selected) ?? { up: selected }) : null;
}

/** zoomed in, what of the drawing does not stand with the selected input takes no pointer (no hover, no press) */
function markAside(): void {
  const near = nearSelected();
  $$<SVGElement>('.board :is([data-part], [data-top], [data-hit])').forEach((element) => {
    const name = element.dataset.part ?? element.dataset.top ?? element.dataset.hit!;
    element.classList.toggle('is-aside', !!near && !['up', 'down', 'left', 'right'].some((way) => near.includes(inputAt(name, way))));
  });
}

/** what has a mapping is coloured; the hole of a stick is its four directions, the head is its click. Zoomed in, only what stands
 *  with the selected input is */
function markMapped(): void {
  const { mapped, directions } = state;
  const near = nearSelected();
  const mark = (attribute: string, among: object) => $$<SVGElement>(`[data-${attribute}]`)
    .forEach((element) => {
      const id = element.dataset[attribute]!;
      element.classList.toggle('is-mapped', id in among && (!near || near.includes(id)));
    });
  mark('part', mapped);
  mark('arm', mapped);
  mark('top', mapped);
  mark('ghost', mapped);
  mark('dir', directions);
}

/** the face of the zoomed input; without one, the face turned to (the other views are of the front) */
function shownFace(): Face {
  const { selected, view } = state;
  if (selected) {
    if (isTop(selected)) return 'top';
    return isRear(selected) || state.fromBack ? 'back' : 'front';
  }
  return view === 'buttons' ? state.face : 'front';
}

const FACE_NAMES: Record<Face, string> = { front: '앞면', back: '뒷면', top: '윗면' };

function drawArrows(face: Face): void {
  $$('.frame__arrow').forEach((arrow) => {
    const to = TURNS[face][arrow.dataset.side as Side]!;
    arrow.setAttribute('aria-label', `${FACE_NAMES[to]} 보기`);
  });
}

export function render(): void {
  const { selected, view, listing, profile } = state;
  app.dataset.view = view;
  app.classList.toggle('profiles-open', state.menu);
  $$('.rail__side [data-profile]').forEach((row) => row.classList.toggle('is-current', Number(row.dataset.profile) === profile));
  app.classList.toggle('zoomed', !!selected);
  app.classList.toggle('with-slots', !!slotsOf(selected));
  const face = shownFace();
  app.classList.toggle('rear', face === 'back');
  app.classList.toggle('from-top', face === 'top');
  drawArrows(face);
  app.classList.toggle('listing', listing);
  $('.frame__mode').classList.toggle('is-current', state.pressing);
  $('.frame__mode').setAttribute('aria-pressed', String(state.pressing));
  $$('.rail [data-view]').forEach((button) => button.classList.toggle('is-current', button.dataset.view === view));
  const on = (attribute: string) => $$<SVGElement>(`[data-${attribute}]`)
    .forEach((element) => element.classList.toggle('is-on', element.dataset[attribute] === selected));
  ['part', 'arm', 'top', 'dir'].forEach(on);
  markMapped();
  markAside();
  drawTags();
  $('.frame__name').textContent = state.name;
  drawStates();

  const shot = camera();
  $('.camera').style.transform = `translate(${shot.x}px, ${shot.y}px) scale(${shot.scale})`;
  // where the shape of the tags begins and ends on screen: the message stands on one of the two lines
  if (view === 'buttons' && !selected) {
    const onScreen = (y: number) => `${$('.content').offsetTop + shot.y + y * shot.scale}px`;
    const ring = face === 'top' ? TOP_RING : RING;
    app.style.setProperty('--guide-top', onScreen(ring.top));
    app.style.setProperty('--guide-bottom', onScreen(ring.bottom));
  }
  if (view === 'touch' && !selected) place($('.touch__area'), part('Screen')!.getBBox(), shot);
  if (!selected) return;                 // the side menu and the slots leave as they are
  app.classList.toggle('menu-left', !!shot.menuLeft);
  $('.panel').classList.toggle('at-left', !!shot.menuLeft);
  drawPanel();
  const around = slotsOf(selected);
  if (!around) return;
  const slots = $('.slots');
  Object.assign(slots.style, { left: `${shot.atX}px`, top: `${shot.atY}px` });
  const box = zoomedBox(selected);
  let radius = (around.up ? box.height : box.width) / 2;
  if (stickOf(selected)) radius = SLOTS_RADIUS.stick;
  else if (Object.keys(around).length === 4) radius = SLOTS_RADIUS.four;
  slots.style.setProperty('--radius', `${radius * shot.scale}px`);
  drawSlots();
}
