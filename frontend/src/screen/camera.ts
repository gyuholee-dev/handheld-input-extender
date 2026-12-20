// SPDX-License-Identifier: GPL-3.0-only
// The camera: how much of the drawing is shown, and where.
import { isDPad, isRear, isStick, shape } from './catalog';
import { $, app } from './dom';
import { CENTRE_X, mirror } from './geometry';
import { state } from './state';

const WHOLE = { x: CENTRE_X, y: 266, width: 940, height: 390 };   // the device with room round it; y is the middle of the device and its display
const DISPLAY = { x: CENTRE_X, y: 266, width: 440, height: 290 };  // the drawn display, when the touch view is shown
const SELECTED_SCALE = { stick: 3.4, dpad: 3.2, top: 2.4, button: 3.2 };
const PANEL_MARGIN = 32;                 // between the zoomed input's half of the screen and the side menu

export interface Shot {
  x: number; y: number; scale: number;
  /** of an input that is zoomed into: where it is on the content, and whether the side menu is on the left */
  atX?: number; atY?: number; menuLeft?: boolean;
}

/** the sizes on screen the camera works with, all in the content's own coordinates */
function frame() {
  const content = $('.content');
  return {
    // main is moving to its final width (the rail leaves while zoomed), so that is worked out, not measured
    width: app.clientWidth - (state.selected ? 0 : Number.parseFloat(getComputedStyle(app).getPropertyValue('--rail'))),
    height: content.clientHeight,
    middleY: app.clientHeight / 2 - content.offsetTop,  // the middle of the whole screen
  };
}

/** where the camera looks: the whole device, the drawn display, or the selected input */
export function camera(): Shot {
  const size = frame();
  // the point (x, y) of the drawing at the point (atX, atY) of the content, at `scale`
  const to = (x: number, y: number, scale: number, atX: number, atY: number): Shot => ({ x: atX - x * scale, y: atY - y * scale, scale });
  const { selected, view } = state;
  if (!selected) {
    if (view !== 'touch') return to(WHOLE.x, WHOLE.y, Math.min(size.width / WHOLE.width, size.height / WHOLE.height), size.width / 2, size.height / 2);
    return to(DISPLAY.x, DISPLAY.y, Math.min(size.width / DISPLAY.width, app.clientHeight / DISPLAY.height), size.width / 2, size.middleY);
  }
  let name = isStick(selected) ? `${selected[0]}Stick` : selected;
  if (isDPad(selected)) name = 'DPad';
  const box = shape(name).getBBox();
  // a side button touched on the back view is at the mirrored place there
  const x = state.fromBack && !isRear(selected) ? mirror(box.x + box.width / 2) : box.x + box.width / 2;
  const y = box.y + box.height / 2;
  let scale = SELECTED_SCALE.button;
  if (isStick(selected)) scale = SELECTED_SCALE.stick;
  else if (isDPad(selected)) scale = SELECTED_SCALE.dpad;
  else if (/Trigger|Bumper|Volume/.test(selected)) scale = SELECTED_SCALE.top;
  const onLeft = x < CENTRE_X;           // the input stays on its own side, the side menu takes the other
  const free = size.width - $('.panel').offsetWidth - PANEL_MARGIN;
  const atX = onLeft ? free / 2 : size.width - free / 2;
  return { ...to(x, y, scale, atX, size.middleY), atX, atY: size.middleY, menuLeft: !onLeft };
}

/** puts an element over a rectangle of the drawing */
export function place(element: HTMLElement, box: DOMRect, view: Shot): void {
  Object.assign(element.style, {
    left: `${view.x + box.x * view.scale}px`, top: `${view.y + box.y * view.scale}px`,
    width: `${box.width * view.scale}px`, height: `${box.height * view.scale}px`,
  });
}
