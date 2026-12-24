// SPDX-License-Identifier: GPL-3.0-only
import { createHttpApi, type Bridge } from './api/http';
import { createWebBridge } from './api/web';
import { startLog } from './lib/logger';
import markup from './screen/screen.html?raw';

// in the desktop shell through the shell, in a browser (web access) straight from the daemon that served the page
const shell = (window as { hix?: Bridge }).hix;
const bridge = shell ?? createWebBridge();
startLog(bridge, location.hash === '#panel' ? 'panel' : shell ? 'desktop' : 'web');

// Each of the two pages brings its own styles. #panel: what the built-in panel shows, drawn by the desktop app offscreen
if (location.hash === '#panel') {
  void import('./panel/start').then((panel) => panel.start());
} else {
  // the screen's code looks its elements up as it is loaded, so the markup is put there first
  document.getElementById('root')!.outerHTML = markup;
  // Pretendard Variable in pieces by ranges of letters (assets/pretendard, SIL OFL 1.1): only the pieces the text needs are loaded
  void Promise.all([import('./screen/styles/screen.scss'), import('./screen'), import('./assets/pretendard/pretendardvariable-dynamic-subset.css')]).then(([, screen]) => screen.start(createHttpApi(bridge)));
}
