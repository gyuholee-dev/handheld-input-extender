// SPDX-License-Identifier: GPL-3.0-only
import { createRoot } from 'react-dom/client';
import { createHttpApi, type Bridge } from './api/http';
import { createMockApi } from './api/mock';
import App from './App';
import './styles/style.scss';

const platform = /Mac/.test(navigator.userAgent) ? 'mac' : /Win/.test(navigator.userAgent) ? 'win' : 'linux';
document.documentElement.dataset.platform = platform; // (the font that differs by system: styles/_fonts.scss)

// in the desktop shell the real daemon, in a browser the mockup's made-up one
const bridge = (window as { hix?: { request: Bridge } }).hix;
const api = bridge ? createHttpApi(bridge.request) : createMockApi();

createRoot(document.getElementById('root')!).render(<App api={api} />);
