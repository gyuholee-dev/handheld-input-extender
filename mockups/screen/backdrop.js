// SPDX-License-Identifier: GPL-3.0-only
// The picture of the screen under the page. It comes in a message, blurred already (electron/backdrop.js).
import { app } from './dom.js';

export function bindBackdrop() {
  const picture = document.createElement('div');
  picture.className = 'backdrop';
  app.prepend(picture);
  addEventListener('message', ({ data }) => {
    if (typeof data?.backdrop !== 'string') return;
    picture.style.backgroundImage = data.backdrop && `url("${data.backdrop}")`;
    picture.classList.toggle('is-shown', !!data.backdrop); // fades in; taken away at once
  });
}

// Not in use for now (screen.js does not call it).
// As a layer the screen slides up each time its window is shown. It is put below the screen as the window is hidden, so
// that the first frame shown is not the screen already in its place. Input is taken while it moves.
export function bindSlide() {
  const place = () => {
    if (document.hidden) app.classList.add('is-away');
    else requestAnimationFrame(() => requestAnimationFrame(() => app.classList.remove('is-away'))); // one frame below first
  };
  document.addEventListener('visibilitychange', place);
  place();
}
