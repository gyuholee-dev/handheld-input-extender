// SPDX-License-Identifier: GPL-3.0-only
import { createRoot } from 'react-dom/client';
import { createMockApi } from './api/mock';
import App from './App';
import './styles/style.scss';

const platform = /Mac/.test(navigator.userAgent) ? 'mac' : /Win/.test(navigator.userAgent) ? 'win' : 'linux';
document.documentElement.dataset.platform = platform; // (the font that differs by system: styles/_fonts.scss)

createRoot(document.getElementById('root')!).render(<App api={createMockApi()} />);
