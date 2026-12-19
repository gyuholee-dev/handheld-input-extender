// SPDX-License-Identifier: GPL-3.0-only
// The picture of the screen under the page. It comes in a message, blurred already (electron/backdrop.js).
import { app } from './dom';

export function bindBackdrop(): void {
  const picture = document.createElement('div');
  picture.className = 'backdrop';
  app.prepend(picture);
  addEventListener('message', ({ data }) => {
    if (typeof data?.backdrop !== 'string') return;
    picture.style.backgroundImage = data.backdrop && `url("${data.backdrop}")`;
    picture.classList.toggle('is-shown', !!data.backdrop); // fades in; taken away at once
  });
}
