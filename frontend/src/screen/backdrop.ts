// SPDX-License-Identifier: GPL-3.0-only
// The picture of the screen under the page. It comes in a message, blurred already (electron/backdrop.js).
import { app } from './dom';

const STORED = '/api/backdrop';      // the last one the device's app took (web access only)

const picture = document.createElement('div');
picture.className = 'backdrop';

function show(source: string): void {
  picture.style.backgroundImage = source && `url("${source}")`;
  picture.classList.toggle('is-shown', !!source); // fades in; taken away at once
}

export function bindBackdrop(): void {
  app.prepend(picture);
  addEventListener('message', ({ data }) => {
    if (typeof data?.backdrop === 'string') show(data.backdrop);
  });
}

/** In a browser: the picture of the device's screen as of the last time its app was opened; none yet, none shown. */
export function loadStoredBackdrop(): void {
  const image = new Image();
  const source = `${STORED}?${Date.now()}`;      // or the one of before stays
  image.onload = () => show(source);
  image.src = source;
}
