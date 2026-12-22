// SPDX-License-Identifier: GPL-3.0-only
// The picture of the screen under the page. It comes in a message, blurred already (electron/backdrop.js).
import { app } from './dom';
import { FROZEN_DARKNESS, LIVE_DARKNESS, overlayOpacity } from './darkness';

const STORED = '/api/backdrop';      // the last one the device's app took (web access only)

const picture = document.createElement('div');
picture.className = 'backdrop';

let fixed = false;      // the development page has its own picture: the device's is never taken then

function show(source: string): void {
  picture.style.backgroundImage = source && `url("${source}")`;
  picture.classList.toggle('is-shown', !!source); // fades in; taken away at once
}

/** Development page only (dev/aids.ts): a picture of its own for the mockup, in place of the device's. */
export function useFixedBackdrop(source: string): void {
  fixed = true;
  show(source);
}

export function bindBackdrop(): void {
  app.style.setProperty('--darkness', String(FROZEN_DARKNESS));      // the picture's (CSS)
  app.style.setProperty('--live-darkness', String(LIVE_DARKNESS));    // the live game's: the layer over it is found from it
  app.style.setProperty('--overlay-opacity', overlayOpacity(LIVE_DARKNESS).toFixed(3));
  app.prepend(picture);
  addEventListener('message', ({ data }) => {
    if (typeof data?.backdrop === 'string') show(data.backdrop);
  });
}

/** In a browser: the picture of the device's screen as of the last time its app was opened; none yet, none shown. */
export function loadStoredBackdrop(): void {
  const image = new Image();
  const source = `${STORED}?${Date.now()}`;      // or the one of before stays
  image.onload = () => { if (!fixed) show(source); };
  image.src = source;
}
