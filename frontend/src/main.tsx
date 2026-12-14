// SPDX-License-Identifier: GPL-3.0-only
import { createRoot } from 'react-dom/client';
import { createHttpApi, type Bridge } from './api/http';
import { createWebBridge } from './api/web';
import App from './App';
import { trackActive } from './lib/active';
import { startLog } from './lib/logger';
import { startNavigation } from './lib/navigate';
import { setScrollbarWidth, sendWheelToPopup, trackScrolling } from './lib/scrolling';
import { startTheme } from './lib/theme';
import { trackTyping } from './lib/typing';
import PanelScreen from './panel/PanelScreen';
import './styles/style.scss';

const platform = /Mac/.test(navigator.userAgent) ? 'mac' : /Win/.test(navigator.userAgent) ? 'win' : 'linux';
document.documentElement.dataset.platform = platform; // (the font that differs by system: styles/_fonts.scss)

// in the desktop shell through the shell, in a browser (web access) straight from the daemon that served the page
const shell = (window as { hix?: Bridge }).hix;
const bridge = shell ?? createWebBridge();
startLog(bridge, location.hash === '#panel' ? 'panel' : shell ? 'desktop' : 'web');
const api = createHttpApi(bridge);
if (location.hash !== '#panel') {
  startTheme();
  trackActive();
  startNavigation();
  setScrollbarWidth();
  trackScrolling();
  sendWheelToPopup();
trackTyping();
}

// #panel: the page that the built-in panel shows, drawn by the desktop app offscreen
createRoot(document.getElementById('root')!).render(location.hash === '#panel' ? <PanelScreen /> : <App api={api} win={shell?.win} desktop={shell?.desktop} />);
