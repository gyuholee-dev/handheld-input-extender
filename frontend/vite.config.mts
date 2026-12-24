// SPDX-License-Identifier: GPL-3.0-only
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { iconLetters } from './icon-letters';

const root = fileURLToPath(new URL('.', import.meta.url));
// the pages under dev/ and what the screen loads for them: in the development install only (scripts/dev.sh)
const devTools = !!process.env.HIX_DEV_TOOLS;

export default defineConfig({
  root,
  base: './',
  plugins: [iconLetters(), react()],
  resolve: { alias: { '@': `${root}src` } },
  server: { host: '127.0.0.1', port: 5180, strictPort: true },
  define: { __DEV_TOOLS__: JSON.stringify(devTools) },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rolldownOptions: { input: { app: `${root}index.html`, ...(devTools ? { dev: `${root}dev/index.html`, icons: `${root}dev/icons.html` } : {}) } },
  },
});
