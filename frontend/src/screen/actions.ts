// SPDX-License-Identifier: GPL-3.0-only
// What is done: selecting an input, assigning an output, the controller's presses.
import { useAppStore } from '@/stores/appStore';
import { isStick, isTop, originalCode, outputOf, slotsOf, type Code } from './catalog';
import { part } from './dom';
import { render } from './render';
import { setButton, setDirection, state } from './state';

const SYSTEM: Record<string, string> = { Guide: 'Steam 메뉴가 열립니다 (원래 동작)', QuickAccess: '퀵메뉴가 열립니다 (원래 동작)' };
const AS_TARGET: Record<string, Code> = { LeftTrigger: 'LT', RightTrigger: 'RT' };
const ANSWER_TIME = 900;                 // how long what was assigned is shown, before the whole device again

let answered = false;                    // assigned by a button: about to go back to the whole device
let backTimer = 0;

export function toast(text: string): void {
  useAppStore.getState().notify(text);
}

/** whatever is pressed meanwhile, the side menu stays: no going back to the whole device */
export function stay(): void {
  answered = false;
  clearTimeout(backTimer);
}

export function select(id: string | null, fromBack = false): void {
  stay();
  state.fromBack = fromBack;
  if (id) { state.view = 'buttons'; state.menu = false; }
  state.selected = id;
  state.listing = false;
  render();
}

/** `value` is what the selected input is to send: a code, for a stick direction also another one ('L:up'), or 'default' for
 *  what it sends by itself */
export function assign(value: string): void {
  const selected = state.selected!;
  state.listing = false;
  if (state.readonly) toast('기본 프로필은 바꿀 수 없습니다');
  else if (isStick(selected)) setDirection(selected, value === 'default' ? selected : value);
  else {
    const lost = setButton(selected, value === 'default' ? undefined : [outputOf(value as Code)]);
    if (lost) toast(`${lost} 기능이 사라집니다. 다른 버튼에 먼저 지정하세요`);
  }
  render();
}

/** a button of the controller was pressed, or a stick pushed */
export function press(id: string): void {
  if (id in SYSTEM) return toast(SYSTEM[id]);
  if (answered || !state.selected) return isStick(id) || part(id) ? select(id) : toast('트리거는 아직 그림에 없습니다');
  if (isStick(state.selected)) {
    const value = isStick(id) ? id : AS_TARGET[id];
    if (!value) return toast('스틱 방향에는 스틱과 트리거만 지정합니다');
    assign(value);
  } else {
    if (isStick(id)) return toast('버튼에는 스틱 방향을 지정할 수 없습니다');
    const code = originalCode(id);
    if (!code) return;
    assign(code);
  }
  // shown for a moment, then back to the whole device; a press meanwhile chooses at once
  answered = true;
  backTimer = window.setTimeout(() => select(null), ANSWER_TIME);
}

/** an input or the display was touched in the drawing; `way` chooses the direction of a stick or of the d-pad. Zoomed in, only
 *  what has a block round it answers */
export function touchPart(name: string, onBack = false, way = 'up'): void {
  if (state.view !== 'buttons') return;
  let id = name;
  if (name === 'LStick' || name === 'RStick') id = `${name[0]}:${way}`;
  else if (name === 'DPad') id = `DPad${way[0].toUpperCase()}${way.slice(1)}`;
  if (state.selected) {
    if (Object.values(slotsOf(state.selected) ?? {}).includes(id)) select(id, state.fromBack);
  } else if (name === 'Screen') { state.view = 'touch'; state.menu = false; render(); }
  else select(id, onBack && !isTop(name));
}
