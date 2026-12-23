// SPDX-License-Identifier: GPL-3.0-only
// The screen of the app. The layout is in screen.html and styles/; state (what is shown), render (state to screen), actions
// (what is done), events (what the user does), tags and camera (the drawing).
import type { Api } from '@/api/client';
import type { Bridge } from '@/api/http';
import { t } from '@/locales';
import { useAppStore } from '@/stores/appStore';
import { select, press } from './actions';
import { bindBackdrop, loadStoredBackdrop } from './backdrop';
import { $, $$, app, setIcon } from './dom';
import { bind, fillProfiles } from './events';
import { bindNotice, notice } from './notice';
import { render } from './render';
import { state } from './state';

/** while the user presses the input to map, the device's buttons reach only the screen (the daemon sees to that) */
function watchPressing(api: Api): () => void {
  let release: (() => void) | null = null;
  return () => {
    const wanted = state.pressing && state.view === 'buttons' && !document.hidden;
    if (wanted && !release) {
      release = api.capture((event) => {
        if (!event || ('ready' in event && !event.ready)) {
          const stop = release;            // let go of it, or the next time the mode is switched on none is asked for
          release = null;
          stop?.();
          state.pressing = false;
          useAppStore.getState().notify('버튼 입력을 받을 수 없습니다');
          draw();
        } else if ('source' in event && event.pressed) press(event.source);
      });
    } else if (!wanted && release) {
      release();
      release = null;
    }
  };
}

let capture = () => {};

function draw() {
  fillProfiles();
  render();
  notice();
}

export function start(api: Api): void {
  const shell = (window as { hix?: Bridge }).hix;
  bind();
  bindBackdrop();
  if (!shell) loadStoredBackdrop();
  bindNotice();
  app.classList.toggle('is-overlay', new URLSearchParams(location.search).has('overlay')); // over the game (electron/overlay-window.js)
  $$('[data-icon]').forEach((element) => setIcon(element, element.dataset.icon!));
  $$('.frame__close, .locked__close').forEach((button) => button.addEventListener('click', () => shell?.win?.close()));
  capture = watchPressing(api);
  $('.app').addEventListener('click', () => capture());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.pressing) { state.pressing = false; draw(); }
    capture();
  });
  draw();                                    // the first drawing, with no motion
  app.getBoundingClientRect();               // the styles are worked out as they are, so that what follows moves
  app.classList.remove('is-starting');
  new ResizeObserver(render).observe(app);

  useAppStore.subscribe((now, before) => {
    // the profile the daemon takes into use (for a game, say) is the one shown
    const active = now.daemon?.active_profile;
    if (active && before.daemon && active !== before.daemon.active_profile && active !== now.editing) {
      select(null);
      now.show(active);
      return;
    }
    // web access is closed while the device's own app is in use, so that the two cannot overwrite each other. The app says
    // itself that its window is up (app_open), in game mode too; app_on_screen is for an app that Steam started. The plugin
    // is asked for by the app alone: web access is open with or without it
    const { daemon } = now;
    const inUse = !shell && !!daemon && (daemon.app_open || daemon.app_on_screen);
    const missing = !!shell && !!daemon?.plugin_missing;
    const locked = inUse || missing;
    const behind = $$('.app > :not(.locked)');      // not the whole app: the close button of the notice stays in use
    if (!shell && behind[0]?.inert && !locked) loadStoredBackdrop();      // the app was in use: it has taken a newer picture
    behind.forEach((element) => { element.inert = locked; });
    $('.locked').hidden = !locked;
    $('.locked__text').textContent = missing ? t.app.pluginMissing : t.app.locked;
    $('.locked__close').hidden = !missing;
    if (locked) state.pressing = false;
    draw();
    capture();
  });
  void useAppStore.getState().start(api);
  api.subscribe((daemon) => useAppStore.getState().received(daemon), (line) => useAppStore.setState({ line }));
  // in the frame of the development page (dev/index.html): what it sends and draws over the screen
  if (__DEV_TOOLS__ && new URLSearchParams(location.search).has('dev')) void import('../dev/aids');
}
