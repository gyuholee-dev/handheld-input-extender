// SPDX-License-Identifier: GPL-3.0-only
import { createRoot } from 'react-dom/client';
import PanelScreen from './PanelScreen';
import './panel.scss';

export const start = () => createRoot(document.getElementById('root')!).render(<PanelScreen />);
