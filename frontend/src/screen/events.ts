// SPDX-License-Identifier: GPL-3.0-only
// What the user does on the screen.
import { PASSTHROUGH_ID } from '@/api/types';
import { useAppStore } from '@/stores/appStore';
import { assign, select, stay, toast, touchPart } from './actions';
import { slotsOf, type Way } from './catalog';
import { $, $$, app, setIcon } from './dom';
import { bindHalo } from './halo';
import { bindHits, wayAt } from './hits';
import { bindNavigation } from './navigate';
import { drawPanel } from './panel';
import { drawStates, render } from './render';
import { setStickSensitivity, state, TURNS, useProfile, type Side, type View } from './state';

/** a row of the side menu's list: the item of the list, and in it the button that is the row */
function listItem(text: string): [HTMLLIElement, HTMLButtonElement] {
  const item = document.createElement('li');
  const row = document.createElement('button');
  row.className = 'sheet__item';
  row.textContent = text;
  item.append(row);
  return [item, row];
}

/** the line that was touched last: a touch deletes only on a line that had been touched already, where the button was in sight */
let touchedLine: Element | null = null;

/** the button on a profile's line that deletes it (the built-in one has none) */
function removeButton(id: string, row: HTMLButtonElement, name: string): HTMLButtonElement {
  const button = document.createElement('button');
  button.className = 'sheet__remove';
  button.setAttribute('aria-label', `${name} 지우기`);
  const icon = document.createElement('i');
  icon.className = 'icon';
  setIcon(icon, 'trash');
  button.append(icon);
  button.addEventListener('click', (event) => {
    if ((event as PointerEvent).pointerType === 'touch' && !button.dataset.inSight) return row.click();
    void useAppStore.getState().remove(id);
  });
  return button;
}

/** the list of the profiles in the side menu, and a row to add one; made anew only when the names changed */
let listed = '';
export function fillProfiles(): void {
  const names = JSON.stringify(state.profiles.map(({ id, name }) => [id, name]));
  if (names === listed) return;
  listed = names;
  const [add, addRow] = listItem('새 프로필');
  const plus = document.createElement('i');
  plus.className = 'icon';
  setIcon(plus, 'plus');
  addRow.prepend(plus);
  add.addEventListener('click', () => void useAppStore.getState().create());
  const rows = state.profiles.map((profile, index) => {
    const [item, row] = listItem(profile.name);
    row.dataset.profile = String(index);
    row.addEventListener('click', () => { useProfile(profile.id); render(); });
    if (profile.id !== PASSTHROUGH_ID) {
      const remove = removeButton(profile.id, row, profile.name);
      item.append(remove);
      item.addEventListener('pointerdown', () => { remove.dataset.inSight = touchedLine === item ? 'yes' : ''; touchedLine = item; });
    }
    return item;
  });
  $('.rail__side .sheet__list').replaceChildren(...rows, add);
}

/** which way from the middle of an input the click or touch was; none when a key made the click (it has no place) */
function wayFrom(event: MouseEvent, input: Element): string | undefined {
  return event.detail ? wayAt(event.clientX, event.clientY, input) : undefined;      // a press of the keyboard has no place
}

/** the board: an input or the display is touched */
function bindBoard(): void {
  $('.board').addEventListener('click', (event) => {
    const tag = (event.target as Element).closest<SVGElement>('.tag');      // a tag stands for its input
    if (tag) return touchPart(tag.dataset.input!, !!tag.closest('.face--back'), tag.dataset.way || undefined);
    const target = (event.target as Element).closest<SVGElement>('[data-part], [data-top], [data-hit]');
    const name = target?.dataset.part ?? target?.dataset.top ?? target?.dataset.hit;
    if (!target || !name) return;
    const face = target.closest('.face');
    // a stick's directions and the d-pad take the way too: from the middle of the input, not of the area touched
    const input = face?.querySelector(`[data-part="${name}"]`) ?? target;
    touchPart(name, face?.classList.contains('face--back'), wayFrom(event, input));
  });
}

function bindRail(): void {
  $$('.rail [data-view]').forEach((button) => button.addEventListener('click', () => { state.view = button.dataset.view as View; select(null); }));
  // the profile button of the nav opens the side menu, its head (with the close mark) closes it
  $$('.rail__profile, .rail__side .sheet__head').forEach((toggle) => toggle.addEventListener('click', () => {
    state.menu = !state.menu;
    state.view = 'buttons';
    select(null);
  }));
  $('.rail__settings').addEventListener('click', () => toast('설정 화면은 아직 없습니다'));
}

function bindPopup(): void {
  $$('.slot').forEach((slot) => slot.addEventListener('click', () => select(slotsOf(state.selected)![slot.dataset.dir as Way]!, state.fromBack)));
  $('.panel .sheet__close').addEventListener('click', () => select(null));
  $('.panel__default').addEventListener('click', () => assign('default'));
  $('.panel__delete').addEventListener('click', () => assign('NONE'));
  $('.panel__more').addEventListener('click', () => { state.listing = true; render(); });
  $('.panel__back').addEventListener('click', () => { state.listing = false; render(); });
  $$('.choices button').forEach((button) => button.addEventListener('click', () => assign(button.dataset.out!)));
  bindSensitivity();
}

const ADJUST_KEYS = ['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'];
const AGAIN_MS = 200;    // after a save nothing moves it for this long, so that pressing again and again does not save each time

/** the sensitivity is saved when the key or the pointer that moves it is let go, not with every step on the way */
function bindSensitivity(): void {
  const slider = $<HTMLInputElement>('.sensitivity input');
  let held = false;
  let savedAt = -AGAIN_MS;
  const save = () => {
    held = false;
    const moved = state.sliding;
    if (!moved) return;
    state.sliding = null;
    savedAt = performance.now();
    setStickSensitivity(moved.stick, moved.value);
    if (state.selected) drawPanel();
  };
  slider.addEventListener('input', () => {
    if (state.sliding || performance.now() - savedAt >= AGAIN_MS) state.sliding = { stick: state.selected!, value: Number(slider.value) };
    drawPanel();                   // a move that came too soon is put back
  });
  slider.addEventListener('keydown', (event) => { if (ADJUST_KEYS.includes(event.key)) held = true; });
  slider.addEventListener('keyup', (event) => { if (ADJUST_KEYS.includes(event.key)) save(); });
  slider.addEventListener('pointerdown', () => { held = true; });
  // on the window: a drag may be let go anywhere
  addEventListener('pointerup', () => { if (held) save(); });
  addEventListener('pointercancel', () => { if (held) save(); });
  slider.addEventListener('change', () => { if (!held) save(); });   // set by neither (an assistive tool)
  slider.addEventListener('blur', save);
}

/** the arrows turn the device to another face */
function bindFaces(): void {
  $$('.frame__arrow').forEach((arrow) => arrow.addEventListener('click', () => {
    state.face = TURNS[state.face][arrow.dataset.side as Side];
    render();
  }));
}

/** whether the screen was last worked by touch (shown at the top) */
function bindInput(): void {
  const worked = (touched: boolean) => {
    if (state.touched === touched) return;
    state.touched = touched;
    drawStates();
  };
  app.addEventListener('pointerdown', (event) => worked(event.pointerType === 'touch'), true);
  addEventListener('keydown', () => worked(false), true);
}

/** the switch between moving about and pressing what is to be mapped */
function bindMode(): void {
  $('.frame__mode').addEventListener('click', () => { state.pressing = !state.pressing; render(); });
}

export function bind(): void {
  app.addEventListener('pointerdown', stay, true);   // whatever is touched meanwhile, the side menu stays
  bindBoard();
  bindHits();
  bindHalo();
  bindRail();
  bindPopup();
  bindMode();
  bindInput();
  bindFaces();
  bindNavigation();
}
