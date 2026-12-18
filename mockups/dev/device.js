// SPDX-License-Identifier: GPL-3.0-only
// DEVELOPMENT ONLY, not part of the app: ?device shows the screen alone, on the device itself.
// The scale is chosen on the screen; the page is laid out at (the screen's pixels / scale).
import './device.scss';
import { app, setIcon } from '../screen/dom.js';

const SCALES = [1, 1.25, 1.5, 1.75, 2];
let scale = 1.5;

function fitScreen(button) {
  const zoom = scale / devicePixelRatio;      // a layout pixel is `scale` pixels of the screen
  Object.assign(app.style, { zoom, width: `${innerWidth / zoom}px`, height: `${innerHeight / zoom}px` });
  button.textContent = `${scale * 100}%`;
}

if (new URLSearchParams(location.search).has('device')) {
  const button = (name, label) => {
    const element = document.createElement('button');
    element.className = name;
    element.setAttribute('aria-label', label);
    app.append(element);
    return element;
  };
  const scaleButton = button('device-scale', '배율');
  const close = button('device-close', '닫기');
  const icon = document.createElement('i');
  icon.className = 'icon';
  close.append(icon);
  setIcon(icon, 'close');
  // asked of the shell, as the app's own button does: a close the page makes itself cannot be held back
  close.addEventListener('click', () => (window.hix ? window.hix.win.close() : window.close()));
  fitScreen(scaleButton);
  scaleButton.addEventListener('click', () => {
    scale = SCALES[(SCALES.indexOf(scale) + 1) % SCALES.length];
    fitScreen(scaleButton);
  });
}
